// The daily publication of the like logs (#747, 定了的, 6 to 8; ADR-0042;
// spec/like.md, "The published like logs", "Counting", "The like counts
// file"): each face's like log and the like counts file, written to the
// data bucket under `likes/` from the table of likes (like-table.ts), and
// the numbers of that file kept, which is what the list of faces gives
// (api.ts, `GET /api/v1/faces`). When it runs is the proof log's object's
// (proof-log.ts, `#dailyLikes`); the order of the lines, the spelling of the
// files and the two numbers are protocol/'s.
//
// Nothing here reads or writes anything of the proof log, and nothing it
// writes says in what order the likes of different cards came.
import { type Day, formatDay, parseDay } from "iamreal-protocol/date.ts";
import { type FaceLikes, LIKE_COUNTS_FILE_NAME, type LikeCount, type LikeLogFile, countLikes, likeCountsFile, likeLogFileName } from "iamreal-protocol/like.ts";
import { type LikeLog, likeScopeFace } from "iamreal-protocol/like-scope.ts";
import { LINES_PER_FILE } from "iamreal-protocol/record.ts";
import { CACHE_DAILY, type FileBucket, TYPE_JSON, TYPE_JSON_LINES, writeAndReadBack } from "./proof-log-files.ts";

/** The place in the data bucket of the published like logs: `likes.json`, and a directory for each face that has a like (docs/api/card-proof.md, "Public files"). */
export const LIKE_DIRECTORY = "likes/";

/**
 * like_counts: one row per like log of the last publication, what
 * `likes.json` says of it: its like scope string, the number of its lines
 * (`likes`), its cards and its recent cards, and its files as a JSON array
 * of `{name, sha256}` in name order.
 *
 * likes_published: at most one row, the date of that publication, which is
 * the date of its count (`YYYY-MM-DD`). No row: the like logs were never
 * published.
 *
 * Both are written whole, in one transaction, once `likes.json` is in the
 * bucket (`publishLikes`); nothing else writes them. They came after the
 * other tables, with SCHEMA_VERSION unchanged (proof-log.ts).
 */
export const LIKE_PUBLICATION_TABLES = [
  `CREATE TABLE IF NOT EXISTS like_counts (
     scope_string TEXT    PRIMARY KEY,
     likes        INTEGER NOT NULL,
     cards        INTEGER NOT NULL,
     recent       INTEGER NOT NULL,
     files        TEXT    NOT NULL
   ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS likes_published (
     id   INTEGER PRIMARY KEY CHECK (id = 1),
     date TEXT    NOT NULL
   )`,
];

/** The numbers of the last publication: its date, or null if there was none, and the two numbers of each like log by its like scope string. A like log without likes is not there. */
export interface PublishedLikeCounts {
  readonly date: string | null;
  readonly counts: Readonly<Record<string, LikeCount>>;
}

/** The date the like logs were last published on, or null. */
export function likesPublishedOn(sql: SqlStorage): string | null {
  return sql.exec<{ date: string }>("SELECT date FROM likes_published WHERE id = 1").toArray()[0]?.date ?? null;
}

/** The numbers of the last publication. */
export function publishedLikeCounts(sql: SqlStorage): PublishedLikeCounts {
  const rows = sql.exec<{ scope_string: string; cards: number; recent: number }>("SELECT scope_string, cards, recent FROM like_counts").toArray();
  return { date: likesPublishedOn(sql), counts: Object.fromEntries(rows.map((r) => [r.scope_string, { cards: r.cards, recent: r.recent }])) };
}

/**
 * The likes kept while a publication runs: the object adds each as it keeps
 * it (proof-log.ts, `acceptLike`), and the publication leaves them out of
 * the like log it is writing, so that the log's files and its numbers are of
 * one moment although requests come in between two files. Only in memory,
 * and only while a publication runs: stored, it would say which likes came
 * about the same time.
 */
export class LikesMeanwhile {
  readonly #keys = new Set<string>();

  static #key(scopeString: string, scopedId: string, n: number): string {
    return `${scopeString} ${scopedId} ${n}`;
  }
  add(scopeString: string, scopedId: string, n: number): void {
    this.#keys.add(LikesMeanwhile.#key(scopeString, scopedId, n));
  }
  has(scopeString: string, scopedId: string, n: number): boolean {
    return this.#keys.has(LikesMeanwhile.#key(scopeString, scopedId, n));
  }
  get size(): number {
    return this.#keys.size;
  }
  /** Begins the moment of the next like log: whatever was kept before it is in that log. */
  clear(): void {
    this.#keys.clear();
  }
}

/**
 * The data bucket's `likes.json` lists more likes than the object keeps, or
 * is not one: it was written by another object. Nothing is then published.
 */
export class LikeLogsDiffer extends Error {}

/**
 * Publishes the like logs, counted on the date `day`:
 *
 *   1. each face's like log, one face after the other: its numbers, then
 *      its files;
 *   2. `likes.json`, the like counts file of all of them;
 *   3. the numbers, for the list of faces (`publishedLikeCounts`).
 *
 * - **`likes.json` is last**, so what it says of a like log is already
 *   there. While the files before it are being written, and after a
 *   publication that broke off until the next try ends well, the files of a
 *   face that has new likes are newer than the `likes.json` of the day
 *   before, and counting again finds them different: the names of the files
 *   do not change from day to day (spec/like.md), so they cannot be put in
 *   place all at once.
 * - **A like log that has no new like is not written again**: a kept like is
 *   never changed or taken away, so as many lines as at the last publication
 *   are the same lines. Its numbers are counted again all the same, as its
 *   recent cards change with the date. A like log with a new like is written
 *   whole: the line goes where its scoped ID puts it.
 * - **One moment for each like log** (`LikesMeanwhile`).
 * - **One file in memory at a time**: 1,000 lines, some 20 MB. Before each,
 *   the object takes the requests that came meanwhile, so a submission waits
 *   for one file, not for the whole like log.
 * - **A published like is never taken back** (spec/like.md): an object that
 *   does not keep every like the bucket's `likes.json` lists (one that took
 *   the place of another, with its table empty) writes nothing over it, and
 *   throws `LikeLogsDiffer`, until somebody has looked.
 */
export async function publishLikes(storage: DurableObjectStorage, bucket: FileBucket, likeLog: LikeLog, day: Day, meanwhile: LikesMeanwhile): Promise<void> {
  const sql = storage.sql;
  await checkPublished(sql, bucket);
  const faces: FaceLikes[] = [];
  for (let scopeString = nextScope(sql, ""); scopeString !== null; scopeString = nextScope(sql, scopeString)) {
    const face = likeScopeFace(likeLog, scopeString);
    if (face === null) throw new Error("likes: a like scope string is not one of this site");
    // The moment of this like log: nothing waits between these two.
    meanwhile.clear();
    const { likes, count } = countOf(sql, scopeString, day);
    const before = sql.exec<{ likes: number; files: string }>("SELECT likes, files FROM like_counts WHERE scope_string = ?", scopeString).toArray()[0];
    const files = before?.likes === likes ? (JSON.parse(before.files) as LikeLogFile[]) : await writeLikeLog(sql, bucket, `${LIKE_DIRECTORY}${face}/`, scopeString, likes, meanwhile);
    faces.push({ scopeString, likes, count, files });
  }
  await writeAndReadBack(bucket, LIKE_DIRECTORY + LIKE_COUNTS_FILE_NAME, new TextEncoder().encode(likeCountsFile(likeLog, { date: day, faces })), { cacheControl: CACHE_DAILY, contentType: TYPE_JSON });
  storage.transactionSync(() => {
    sql.exec("DELETE FROM like_counts");
    for (const f of faces) sql.exec("INSERT INTO like_counts (scope_string, likes, cards, recent, files) VALUES (?, ?, ?, ?, ?)", f.scopeString, f.likes, f.count.cards, f.count.recent, JSON.stringify(f.files));
    sql.exec("INSERT OR REPLACE INTO likes_published (id, date) VALUES (1, ?)", formatDay(day));
  });
}

/** Throws `LikeLogsDiffer` unless the object keeps at least as many likes of each like log as the bucket's `likes.json` lists, if there is one. */
async function checkPublished(sql: SqlStorage, bucket: FileBucket): Promise<void> {
  const stored = await bucket.get(LIKE_DIRECTORY + LIKE_COUNTS_FILE_NAME);
  if (stored === null) return;
  const text = await stored.text();
  let faces: { scope_string: string; likes: number }[];
  try {
    faces = (JSON.parse(text) as { faces: { scope_string: string; likes: number }[] }).faces.map(({ scope_string, likes }) => ({ scope_string, likes }));
  } catch {
    throw new LikeLogsDiffer("the bucket's like counts file is not one");
  }
  for (const face of faces) {
    const { kept } = sql.exec<{ kept: number }>("SELECT COUNT(*) AS kept FROM likes WHERE scope_string = ?", face.scope_string).one();
    if (!(kept >= face.likes)) throw new LikeLogsDiffer("the bucket's like counts file lists likes the object does not keep");
  }
}

/** The first like scope string after `after` that has a like, in the order of `likes.json`; null for none. */
function nextScope(sql: SqlStorage, after: string): string | null {
  return sql.exec<{ scope_string: string }>("SELECT scope_string FROM likes WHERE scope_string > ? ORDER BY scope_string LIMIT 1", after).toArray()[0]?.scope_string ?? null;
}

/** The number of likes of a like log now, and its two numbers on `day`. Every like kept is a valid one (proof-log.ts, `acceptLike`), and stays so (spec/like.md, "Verifying a like"). */
function countOf(sql: SqlStorage, scopeString: string, day: Day): { likes: number; count: LikeCount } {
  const likes: { scopedId: string; date: Day; valid: true }[] = [];
  for (const row of sql.exec<{ scoped_id: string; date: string }>("SELECT scoped_id, date FROM likes WHERE scope_string = ?", scopeString)) {
    const date = parseDay(row.date);
    if (date === null) throw new Error("likes: a date is not a date");
    likes.push({ scopedId: row.scoped_id, date, valid: true });
  }
  return { likes: likes.length, count: countLikes(likes, day) };
}

/** Writes the `likes` lines of a like log, without those kept meanwhile, as its files in `directory`, each read back and compared byte for byte. Returns the files, as `likes.json` lists them. */
async function writeLikeLog(sql: SqlStorage, bucket: FileBucket, directory: string, scopeString: string, likes: number, meanwhile: LikesMeanwhile): Promise<LikeLogFile[]> {
  const files: LikeLogFile[] = [];
  let last = { scopedId: "", n: 0 };
  for (let before = 0; before < likes; before += LINES_PER_FILE) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    const lines: string[] = [];
    const wanted = Math.min(LINES_PER_FILE, likes - before);
    // As many rows more as may have to be left out.
    const rows = sql.exec<{ scoped_id: string; n: number; line: string }>("SELECT scoped_id, n, line FROM likes WHERE scope_string = ? AND (scoped_id, n) > (?, ?) ORDER BY scoped_id, n LIMIT ?", scopeString, last.scopedId, last.n, wanted + meanwhile.size);
    for (const row of rows) {
      if (lines.length === wanted || meanwhile.has(scopeString, row.scoped_id, row.n)) continue;
      lines.push(row.line);
      last = { scopedId: row.scoped_id, n: row.n };
    }
    if (lines.length !== wanted) throw new Error("the stored likes are fewer than they were counted");
    const name = likeLogFileName(before);
    files.push({ name, sha256: await writeAndReadBack(bucket, directory + name, new TextEncoder().encode(lines.join("")), { cacheControl: CACHE_DAILY, contentType: TYPE_JSON_LINES }) });
  }
  return files;
}
