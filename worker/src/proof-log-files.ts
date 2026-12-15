// The log directory in the data bucket (spec/record.md, "Data domain
// layout"): where its files are, how one is written, and how one
// is read again. Which files there are and what is in them is the proof log's
// object's (proof-log.ts); their names and the spelling of a record hash list
// are protocol/'s.
//
// The bucket is written through the binding only, and nothing here or
// anywhere in the Worker sends one of these files to anybody: they are
// downloaded from the data domain, which does not run the Worker.
import { hexOf, sha256Hex } from "iamreal-protocol/bytes.ts";
import { type Day, formatDay, parseDay } from "iamreal-protocol/date.ts";
import { FINGERPRINT_FILE_NAME, LINES_PER_FILE, proofLogFileName } from "iamreal-protocol/record.ts";

/** The log directory's place in the data bucket (spec/record.md, "Data domain layout"). */
export const PROOF_LOG_DIRECTORY = "proof-log/";

/** Full log files can be rewritten when an account is redacted or restored. */
export const CACHE_FULL_FILE = "public, max-age=3600";
/** The hashes of those records remain fixed. */
export const CACHE_FULL_HASH_LIST = "public, max-age=31536000, immutable";

/**
 * The `Cache-Control` of what the proof log's object writes once a day and
 * writes again the next: the last log file, which is not full, and its
 * record hash list; the card state file of a date; the fingerprint file
 * (ADR-0027); the declaration summaries.
 */
export const CACHE_DAILY = "public, max-age=60";

/** The fingerprint file's place in the data bucket. */
export const FINGERPRINT_FILE = PROOF_LOG_DIRECTORY + FINGERPRINT_FILE_NAME;

/** The redaction history's place in the data bucket (spec/record.md, "Redaction log"). */
export const REDACTIONS_FILE = PROOF_LOG_DIRECTORY + "redactions.jsonl";

/** Where the card state file of a date in Taiwan goes (spec/record.md, "Data domain layout"). */
export function cardStateFileKey(date: Day): string {
  return `${PROOF_LOG_DIRECTORY}card-state/${formatDay(date)}.jsonl`;
}

/**
 * The declaration summary's place in the data bucket
 * (spec/declaration-summary.md): beside the log directory, not in it. The
 * summary is computed from the proof log, and is not part of it.
 */
export const SUMMARY_DIRECTORY = "summary/";

/** The place in the data bucket of the declaration summary of a date in Taiwan. */
export function summaryKey(date: Day): string {
  return `${SUMMARY_DIRECTORY}${formatDay(date)}.jsonl`;
}

/** The place of the newest declaration summary: the one of the last date published, under a name that does not change. */
export const SUMMARY_LATEST = `${SUMMARY_DIRECTORY}latest.jsonl`;

/** How many dates the declaration summaries of a date are kept: the date published and the 6 before it. */
export const SUMMARY_DAYS_KEPT = 7;

/**
 * Deletes the declaration summaries of the dates before the last
 * `SUMMARY_DAYS_KEPT` up to `date`, and nothing else: only the objects
 * under `SUMMARY_DIRECTORY` named for a date, so the newest
 * (`SUMMARY_LATEST`) and whatever else is there stay. Deleting what is
 * no longer there is not a failure.
 */
export async function deleteOldSummaries(bucket: FileBucket, date: Day, retained: ReadonlySet<string> = new Set()): Promise<void> {
  const earliestKept = date - (SUMMARY_DAYS_KEPT - 1);
  let cursor: string | undefined;
  do {
    const listed = await bucket.list({ prefix: SUMMARY_DIRECTORY, ...(cursor !== undefined && { cursor }) });
    for (const { key } of listed.objects) {
      // A date read from the name, and written back to the same name: only a summary of a date.
      const of = key.endsWith(".jsonl") ? parseDay(key.slice(SUMMARY_DIRECTORY.length, -".jsonl".length)) : null;
      if (of !== null && key === summaryKey(of) && of < earliestKept && !retained.has(key)) await bucket.delete(key);
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor !== undefined);
}

/**
 * The `Content-Type` of the log directory's files of lines of JSON
 * (`.jsonl`): the log files, and whatever else of the directory is
 * written in that form. It is not a type registered with IANA, only the
 * usual name for such a file; nothing that reads the proof log depends on it.
 */
export const TYPE_JSON_LINES = "application/x-ndjson";

/**
 * The `Content-Type` of a record hash list (`.txt`): text a person checks
 * a hash against, which a browser then shows as it is.
 */
export const TYPE_TEXT = "text/plain; charset=utf-8";

/** The headers an object of the data bucket is written with. */
export interface FileHeaders {
  readonly cacheControl: string;
  readonly contentType: string;
}

/** The headers of what is written once a day as lines of JSON: the card state file, the fingerprint file, the declaration summary. */
export const DAILY_JSON_LINES: FileHeaders = { cacheControl: CACHE_DAILY, contentType: TYPE_JSON_LINES };

/** What the proof log's object uses of the data bucket: listing and deleting only for the declaration summaries it no longer keeps (`deleteOldSummaries`). */
export type FileBucket = Pick<R2Bucket, "put" | "get" | "list" | "delete">;

/**
 * Writes an object and reads it back: it returns, with the SHA-256 of the
 * bytes, only once the bucket gives exactly these bytes under this key,
 * with these headers. Otherwise it throws; the message names the key and
 * nothing of the content.
 *
 * The bucket is given the SHA-256 with the bytes, to check what it
 * received by (README.md, "寫滿的紀錄檔搬到 R2", says what is known of
 * that): bytes that changed on the way are then not stored at all, where
 * the reading back alone would find them only once they are under the
 * object's public name.
 *
 * Writing the same bytes again leaves the same object, so a caller that
 * does not know how far an earlier try came simply calls this again.
 *
 * With `over`, the object is written only over the one the caller read:
 * the object of that ETag, or, with null, only where there is still no
 * object. If the bucket holds anything else by then, nothing is written
 * and this throws.
 */
export async function writeAndReadBack(bucket: FileBucket, key: string, bytes: Uint8Array, headers: FileHeaders, over?: { readonly etag: string | null }): Promise<string> {
  const sha256 = await sha256Hex(bytes);
  const onlyIf = over === undefined ? undefined : over.etag === null ? new Headers({ "If-None-Match": "*" }) : { etagMatches: over.etag };
  const written = await bucket.put(key, bytes, { httpMetadata: { cacheControl: headers.cacheControl, contentType: headers.contentType }, sha256, ...(onlyIf !== undefined && { onlyIf }) });
  // A write whose condition does not hold stores nothing and gives null.
  if (written === null) throw new Error(`${key} is no longer the object that was read: it was not written over`);
  const stored = await readBack(bucket, key, headers);
  if (!(await isBytes(stored.body, bytes))) throw new Error(`${key} read back is not the bytes that were written`);
  return sha256;
}

/** The number of bytes and the SHA-256 of what `chunks` gives, read as it comes and not kept. */
export async function lengthAndSha256(chunks: Iterable<Uint8Array> | AsyncIterable<Uint8Array>): Promise<{ length: number; sha256: string }> {
  const digest = new crypto.DigestStream("SHA-256");
  const writer = digest.getWriter();
  let length = 0;
  for await (const chunk of chunks) {
    await writer.write(chunk);
    length += chunk.length;
  }
  await writer.close();
  return { length, sha256: hexOf(new Uint8Array(await digest.digest)) };
}

/** What `writeStreamAndReadBack` writes: a stream of bytes, with their number and their SHA-256, both known before it is read. */
export interface StreamToWrite {
  readonly stream: ReadableStream<Uint8Array>;
  readonly length: number;
  readonly sha256: string;
}

/**
 * Writes an object from a stream and reads it back, holding neither in
 * memory: `writeAndReadBack` for an object too large to hold. It returns
 * only once the bucket gives, under this key and with these headers, an
 * object of `body.length` bytes whose SHA-256 is `body.sha256`. Otherwise
 * it throws; the message names the key and nothing of the content.
 *
 * The bucket is given the SHA-256 with the stream, as `writeAndReadBack`
 * gives it with the bytes: if what it received is not those bytes, nothing
 * is stored. A stream that gives other than `body.length` bytes, or fails,
 * stores nothing either (`FixedLengthStream`). The object is read back
 * through a SHA-256 in place of a comparison of bytes, which would need
 * the bytes that were written.
 *
 * Writing the same bytes again leaves the same object, so a caller that
 * does not know how far an earlier try came simply calls this again.
 *
 * With `over`, as with `writeAndReadBack`, the object is written only over
 * the one the caller read, or, with null, only where there is none.
 */
export async function writeStreamAndReadBack(bucket: FileBucket, key: string, body: StreamToWrite, headers: FileHeaders, over?: { readonly etag: string | null }): Promise<void> {
  // The bucket takes a stream only of a known length.
  const sized = body.stream.pipeThrough(new FixedLengthStream(body.length));
  const onlyIf = over === undefined ? undefined : over.etag === null ? new Headers({ "If-None-Match": "*" }) : { etagMatches: over.etag };
  try {
    const written = await bucket.put(key, sized, { httpMetadata: { cacheControl: headers.cacheControl, contentType: headers.contentType }, sha256: body.sha256, ...(onlyIf !== undefined && { onlyIf }) });
    if (written === null) throw new Error(`${key} is no longer the object that was read: it was not written over`);
  } catch (e) {
    // A write that failed without reading the stream to its end: the rest is not read.
    await sized.cancel().catch(() => undefined);
    throw e;
  }
  const stored = await readBack(bucket, key, headers);
  const read = await lengthAndSha256(stored.body);
  if (read.length !== body.length || read.sha256 !== body.sha256) throw new Error(`${key} read back is not the bytes that were written`);
}

/** The object just written under `key`, once it is there with these headers; otherwise this throws, its body unread. */
async function readBack(bucket: FileBucket, key: string, headers: FileHeaders): Promise<R2ObjectBody> {
  const stored = await bucket.get(key);
  if (stored === null) throw new Error(`${key} is not in the bucket after it was written`);
  if (stored.httpMetadata?.cacheControl !== headers.cacheControl || stored.httpMetadata.contentType !== headers.contentType) {
    await stored.body.cancel();
    throw new Error(`${key} does not carry the headers it was written with`);
  }
  return stored;
}

/** Whether a stream gives exactly `bytes`. It is compared as it comes, so that the object is not held in memory a second time. */
async function isBytes(stream: ReadableStream<Uint8Array>, bytes: Uint8Array): Promise<boolean> {
  let at = 0;
  let same = true;
  // The stream is read to its end, also after the first difference.
  for await (const chunk of stream) {
    if (!same) continue;
    if (at + chunk.length > bytes.length) same = false;
    else for (let i = 0; i < chunk.length; i++) if (chunk[i] !== bytes[at + i]) { same = false; break; }
    at += chunk.length;
  }
  return same && at === bytes.length;
}

/**
 * The lines of a full log file as the bucket has it, each with its LF:
 * the file that follows the first `before` records, whose bytes have this
 * SHA-256. Throws if the file is not there, is not those bytes, or is not
 * LINES_PER_FILE lines.
 */
export async function readFullFile(bucket: FileBucket, before: number, sha256: string): Promise<string[]> {
  const key = PROOF_LOG_DIRECTORY + proofLogFileName(before);
  const stored = await bucket.get(key);
  if (stored === null) throw new Error(`${key} is not in the bucket`);
  const bytes = new Uint8Array(await stored.arrayBuffer());
  if ((await sha256Hex(bytes)) !== sha256) throw new Error(`${key} is not the bytes that were written`);
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const lines: string[] = [];
  for (let at = 0; at < text.length; ) {
    const lf = text.indexOf("\n", at);
    if (lf < 0) throw new Error(`${key} does not end with LF`);
    lines.push(text.slice(at, lf + 1));
    at = lf + 1;
  }
  if (lines.length !== LINES_PER_FILE) throw new Error(`${key} is not ${LINES_PER_FILE} lines`);
  return lines;
}
