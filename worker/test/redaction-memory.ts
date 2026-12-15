// Measures the memory the proof log's object needs, for a redaction history of N lines, on each path that reads the
// whole history (#1728; worker/docs/submit-record.md, "遮蔽紀錄"). Not part of `pnpm test`. In Node 22:
//   node --experimental-strip-types test/redaction-memory.ts <lines>…
// Each path runs alone in a child Node, again and again with a smaller heap (`--max-old-space-size`, 2 MiB a step,
// a young generation of 1 MiB), and the smallest heap it runs to the end in is printed: the most it holds at once,
// garbage included, with Node's own few MiB. The paths do what the object's code does, with the real `RedactionLog`;
// the bucket's object and the rows of SQLite are made as they are read, so neither is counted. A rebuild's
// beginning also holds the bucket's bytes, outside the heap, while it decodes them. Node's V8 does not compress
// pointers and workerd's does, so a Worker needs less than this.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { type RedactionLog as Log, RedactionLog } from "iamreal-protocol/redactions.ts";
import { Sha256 } from "iamreal-protocol/sha256-stream.ts";
import { auditLine } from "../src/redaction-write.ts";

// Redact and restore in pairs at six-digit seqs, as #1347 measured: some 99 bytes a line.
function line(i: number): string {
  const seq = 100000 + Math.floor(i / 2);
  return i % 2 === 0
    ? JSON.stringify({ date: "2026-12-15", action: "redact", seq, platform: "threads", reason: "law", kind: "refresh" })
    : JSON.stringify({ date: "2026-12-15", action: "restore", seq, platform: "threads", reason: "error" });
}
/** The rows of `redaction_lines`, one at a time. */
function* rows(n: number): Generator<string> {
  for (let i = 0; i < n; i++) yield line(i);
}
/** The bucket's object as the stream gives it: text in chunks of some 64 KiB. */
async function* body(n: number): AsyncGenerator<string> {
  let chunk = "";
  for (const row of rows(n)) {
    chunk += row + "\n";
    if (chunk.length >= 65536) { yield chunk; chunk = ""; }
  }
  yield chunk;
}
/** `localHistory`: the rows of the table, added a line at a time. */
function localHistory(n: number): Log {
  const history = new RedactionLog();
  for (const row of rows(n)) history.add(row);
  return history;
}
/** Writing the history back (`#writeHistory`): the old object streamed again, then the new lines; nothing of it kept. */
async function write(n: number, lines: readonly string[]): Promise<number> {
  let bytes = 0;
  for await (const chunk of body(n)) bytes += new TextEncoder().encode(chunk).length;
  return bytes + lines.reduce((sum, l) => sum + l.length + 1, 0);
}
const appended = [auditLine({ target: { scopeString: "test", scopedId: "", platform: "threads", username: "alice" }, action: "redact", entries: [], date: "2026-12-15", previousCount: 0, previousDigest: "" }, { seq: 900000, kind: "first", commitment: "" })];
/** `appendJob`, without its limit, which is what is being chosen. */
const append = (history: Log) => { for (const l of appended) history.add(l); };

/** Each path, returning what it holds at its end so that none of it is let go before. */
const PATHS: Record<string, (n: number) => Promise<unknown>> = {
  // 遮蔽一筆, at its largest a restoration (`#changeAccountRedaction`): the history read from the bucket, the digest of
  // the table's rows, the number of lines of each seq, and the local history for the plan, at once.
  redaction: async n => {
    const read = await RedactionLog.read(body(n));
    const saved = new Sha256();
    for (const row of rows(n)) saved.update(row + "\n");
    if (saved.hex() !== read.prefixHash(read.count)) throw new Error("digests differ");
    const versions = new Map<number, number>();
    for (const { seq } of read.accounts()) versions.set(seq, (versions.get(seq) ?? 0) + 1);
    const local = localHistory(n);
    append(read);
    return [read, versions, local];
  },
  // `#finishRedaction`: the history read again, keeping the hash at the job's count, and written back as a stream.
  finish: async n => {
    const finish = await RedactionLog.read(body(n), [n]);
    finish.prefixHash(n);
    append(finish);
    if (await write(n, appended) !== finish.bytes) throw new Error("lengths differ");
    return finish;
  },
  // 延後公布 (`#publishDeferred`): the history read from the bucket, the deferred lines added, written back.
  deferred: async n => {
    const deferred = await RedactionLog.read(body(n), [n]);
    append(deferred);
    await write(n, appended);
    return deferred;
  },
  // 換日 (`#publish`): the history read from the bucket, then once more for the hash of the prefix it fixes.
  publish: async n => [await RedactionLog.read(body(n), [0]), await RedactionLog.read(body(n), [n - 1])],
  // 重建一步 and `#fillViews`: the local history from the table.
  rebuildStep: async n => localHistory(n),
  // 開始重建 (`beginRebuild`): the bucket's object as bytes (outside the heap), decoded to one text, and the history read from it.
  beginRebuild: async n => {
    const bytes = new Uint8Array(n * 100 + 65536);
    let length = 0;
    for await (const chunk of body(n)) length += new TextEncoder().encodeInto(chunk, bytes.subarray(length)).written;
    const text = new TextDecoder().decode(bytes.subarray(0, length));
    return [text, new RedactionLog(text)];
  },
};

const [, , first, second] = process.argv;
if (first === "--path") {
  await PATHS[second!]!(Number(process.argv[4]));
} else {
  const script = fileURLToPath(import.meta.url);
  for (const n of process.argv.slice(2).map(Number)) {
    const out: Record<string, number> = { lines: n, mib: +(new RedactionLog(Array.from(rows(n), l => l + "\n").join("")).bytes / 2 ** 20).toFixed(1) };
    for (const path of Object.keys(PATHS)) {
      for (let heap = 8; heap <= 256; heap += 2) {
        const child = spawnSync(process.execPath, [`--max-old-space-size=${heap}`, "--max-semi-space-size=1", "--experimental-strip-types", script, "--path", path, String(n)], { stdio: "ignore" });
        if (child.status === 0) { out[path] = heap; break; }
      }
    }
    console.log(JSON.stringify(out));
  }
}
