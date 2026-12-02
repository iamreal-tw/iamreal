// The daily publication of the like logs (#747, 定了的, 6 to 8; ADR-0042;
// spec/like.md, "The published like logs", "Counting", "The like counts
// file"): each face's like log and the like counts file, written to the
// data bucket under `likes/` from the table of likes (like-table.ts), and
// the numbers of that file kept, which is what the list of faces gives
// (api.ts, `GET /api/v1/faces`). When it runs is the proof log's object's
// (proof-log.ts, `#dailyLikes`). The two numbers, the like counts file and
// the files' names are protocol/'s (`countLikes`, `likeCountsFile`,
// `likeLogFileName`). The order of the lines is the order of the table's
// key, and the cut into files is made here, as protocol/'s `likeLogFiles`
// needs the whole like log in memory; cmd/iamreal-verify reads the result
// (test/like-publication-verify.test.ts).
//
// Nothing here reads or writes anything of the proof log, and nothing it
// writes says in what order the likes of different cards came, beyond the
// date each was published on.
import { sha256Hex } from "iamreal-protocol/bytes.ts";
import { type Day, formatDay, parseDay } from "iamreal-protocol/date.ts";
import { type FaceLikes, LIKE_COUNTS_FILE_NAME, type LikeCount, type LikeLogFile, countLikes, likeCountsFile, likeLogFileName } from "iamreal-protocol/like.ts";
import { type LikeLog, likeScopeFace } from "iamreal-protocol/like-scope.ts";
import { LINES_PER_FILE } from "iamreal-protocol/record.ts";
import { CACHE_DAILY, DAILY_JSON_LINES, type FileBucket, TYPE_JSON, writeAndReadBack } from "./proof-log-files.ts";

/** The place in the data bucket of the published like logs: `likes.json`, and a directory for each face that has a like (docs/api/card-proof.md, "Public files"). */
export const LIKE_DIRECTORY = "likes/";
const COUNTS_KEY = LIKE_DIRECTORY + LIKE_COUNTS_FILE_NAME;

/**
 * like_counts: one row per like log of the last publication, what
 * `likes.json` says of it: its like scope string, the number of its lines
 * (`likes`), its cards and its recent cards, and its files as a JSON array
 * of `{name, sha256}` in name order.
 *
 * like_publication: exactly one row (`id` 1).
 *
 *   published  the date of the last publication, which is the date of its
 *              count (`YYYY-MM-DD`); null if there was none
 *   moment     the date of the publication that has begun and not ended
 *              well; null if none
 *   in_bucket  the SHA-256 of the `likes.json` the object last wrote and
 *              read back, or found in the bucket as its own; null if none
 *   writing    the SHA-256 of the `likes.json` it last began to write; null
 *              once it is known to be in the bucket
 *
 * likes_waiting: the likes kept since the publication of `moment` began, by
 * the key of `likes`. They are in none of its files and wait for the next
 * date. Empty when no publication has begun: kept longer, it would say
 * which likes came about the same time. Once the date's publication ended
 * well, comparing its files with the next date's says the same to anyone;
 * until then, the list says more than the public files do.
 *
 * They came after the other tables, with SCHEMA_VERSION unchanged
 * (proof-log.ts).
 */
export const LIKE_PUBLICATION_TABLES = [
  `CREATE TABLE IF NOT EXISTS like_counts (
     scope_string TEXT    PRIMARY KEY,
     likes        INTEGER NOT NULL,
     cards        INTEGER NOT NULL,
     recent       INTEGER NOT NULL,
     files        TEXT    NOT NULL
   ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS like_publication (
     id        INTEGER PRIMARY KEY CHECK (id = 1),
     published TEXT,
     moment    TEXT,
     in_bucket TEXT,
     writing   TEXT
   )`,
  "INSERT OR IGNORE INTO like_publication (id) VALUES (1)",
  `CREATE TABLE IF NOT EXISTS likes_waiting (
     scope_string TEXT    NOT NULL,
     scoped_id    TEXT    NOT NULL,
     n            INTEGER NOT NULL,
     PRIMARY KEY (scope_string, scoped_id, n)
   ) WITHOUT ROWID`,
];

/** The likes of the moment of the publication that has begun: those kept and not waiting for the next date. */
const OF_THE_MOMENT = "NOT EXISTS (SELECT 1 FROM likes_waiting w WHERE w.scope_string = likes.scope_string AND w.scoped_id = likes.scoped_id AND w.n = likes.n)";

/** The numbers of the last publication: its date, or null if there was none, and the two numbers of each like log by its like scope string. A like log without likes is not there. */
export interface PublishedLikeCounts {
  readonly date: string | null;
  readonly counts: Readonly<Record<string, LikeCount>>;
}

/** The row of `like_publication`. */
type Publication = { readonly published: string | null; readonly moment: string | null; readonly in_bucket: string | null; readonly writing: string | null };
const publicationOf = (sql: SqlStorage): Publication => sql.exec<Publication>("SELECT published, moment, in_bucket, writing FROM like_publication WHERE id = 1").one();

/** The date the like logs were last published on, or null. */
export const likesPublishedOn = (sql: SqlStorage): string | null => publicationOf(sql).published;

/** The numbers of the last publication. */
export function publishedLikeCounts(sql: SqlStorage): PublishedLikeCounts {
  const rows = sql.exec<{ scope_string: string; cards: number; recent: number }>("SELECT scope_string, cards, recent FROM like_counts").toArray();
  return { date: likesPublishedOn(sql), counts: Object.fromEntries(rows.map((r) => [r.scope_string, { cards: r.cards, recent: r.recent }])) };
}

/** Called in the transaction that keeps a like (proof-log.ts, `acceptLike`): while a publication has begun and not ended well, the like waits for the next date. */
export function waitIfPublishing(sql: SqlStorage, scopeString: string, scopedId: string, n: number): void {
  if (publicationOf(sql).moment !== null) sql.exec("INSERT INTO likes_waiting (scope_string, scoped_id, n) VALUES (?, ?, ?)", scopeString, scopedId, n);
}

/** The data bucket's `likes.json` is not one this object wrote: another object did. Nothing is then published. */
export class LikeLogsDiffer extends Error {}

/**
 * Publishes the like logs, counted on the date `day`:
 *
 *   1. the bucket's `likes.json` is the object's own, or there is none;
 *      then the moment of the publication, if this date has none yet;
 *   2. each face's like log, one face after the other: its numbers, then
 *      its files;
 *   3. `likes.json`, the like counts file of all of them;
 *   4. the numbers, for the list of faces (`publishedLikeCounts`).
 *
 * - **One moment for a date.** It is stored, so a publication that failed
 *   and is tried again on the same date, also by an object that started
 *   again, is of the same likes and writes the same bytes; the likes kept
 *   since wait for the next date (`likes_waiting`). With a moment for each
 *   try, whoever downloaded the files of two tries would know which likes
 *   came between them, to the minute (ADR-0042 sorts by scoped ID so that
 *   nobody does). A date that ended without a publication is given up, and
 *   the next date takes its own moment.
 * - **`likes.json` is last**, so what it says of a like log is already
 *   there. While the files before it are being written, and after a
 *   publication that broke off until a later try ends well, the files of a
 *   face that has new likes are newer than the `likes.json` of the
 *   publication before, and counting again finds them different: the names
 *   of the files do not change from day to day (spec/like.md), so they
 *   cannot be put in place all at once.
 * - **A like log that has no new like is not written again**: a kept like is
 *   never changed or taken away, so as many lines as at the last publication
 *   are the same lines. Its numbers are counted again all the same, as its
 *   recent cards change with the date. A like log with a new like is written
 *   whole: the line goes where its scoped ID puts it. Without a `likes.json`
 *   in the bucket every like log is written, as somebody emptied `likes/`.
 * - **A published like is never taken back** (spec/like.md): if the bucket's
 *   `likes.json` is not one this object wrote (it took the place of another,
 *   or its storage was put back to an earlier time), it writes nothing and
 *   throws `LikeLogsDiffer`, until somebody has looked.
 * - **One file in memory at a time**: 1,000 lines, some 20 MB. Before each,
 *   the object takes the requests that came meanwhile, so a submission waits
 *   for one file, not for the whole like log.
 */
export async function publishLikes(storage: DurableObjectStorage, bucket: FileBucket, likeLog: LikeLog, day: Day): Promise<void> {
  const sql = storage.sql;
  const stored = await bucket.get(COUNTS_KEY);
  const inBucket = stored === null ? null : await sha256Hex(new Uint8Array(await stored.arrayBuffer()));
  const own = publicationOf(sql);
  if (inBucket !== null && inBucket !== own.in_bucket && inBucket !== own.writing) throw new LikeLogsDiffer("the bucket's like counts file is not one this object wrote");

  storage.transactionSync(() => {
    if (publicationOf(sql).moment === formatDay(day)) return;
    sql.exec("DELETE FROM likes_waiting");
    sql.exec("UPDATE like_publication SET moment = ? WHERE id = 1", formatDay(day));
  });

  const faces: FaceLikes[] = [];
  for (let scopeString = nextScope(sql, ""); scopeString !== null; scopeString = nextScope(sql, scopeString)) {
    const face = likeScopeFace(likeLog, scopeString);
    if (face === null) throw new Error("likes: a like scope string is not one of this site");
    const { likes, count } = countOf(sql, scopeString, day);
    const before = inBucket === null ? undefined : sql.exec<{ likes: number; files: string }>("SELECT likes, files FROM like_counts WHERE scope_string = ?", scopeString).toArray()[0];
    const files = before?.likes === likes ? (JSON.parse(before.files) as LikeLogFile[]) : await writeLikeLog(sql, bucket, `${LIKE_DIRECTORY}${face}/`, scopeString, likes);
    faces.push({ scopeString, likes, count, files });
  }

  const file = new TextEncoder().encode(likeCountsFile(likeLog, { date: day, faces }));
  // Before it is written: if its answer is lost, the next try finds it in the bucket and knows it for its own.
  const sha256 = await sha256Hex(file);
  sql.exec("UPDATE like_publication SET in_bucket = ?, writing = ? WHERE id = 1", inBucket, sha256);
  await writeAndReadBack(bucket, COUNTS_KEY, file, { cacheControl: CACHE_DAILY, contentType: TYPE_JSON }, { etag: stored?.etag ?? null });

  storage.transactionSync(() => {
    sql.exec("DELETE FROM like_counts");
    for (const f of faces) sql.exec("INSERT INTO like_counts (scope_string, likes, cards, recent, files) VALUES (?, ?, ?, ?, ?)", f.scopeString, f.likes, f.count.cards, f.count.recent, JSON.stringify(f.files));
    sql.exec("DELETE FROM likes_waiting");
    sql.exec("UPDATE like_publication SET published = ?, moment = NULL, in_bucket = ?, writing = NULL WHERE id = 1", formatDay(day), sha256);
  });
}

/** The first like scope string after `after` that has a like of the moment, in the order of `likes.json`; null for none. */
function nextScope(sql: SqlStorage, after: string): string | null {
  return sql.exec<{ scope_string: string }>(`SELECT scope_string FROM likes WHERE scope_string > ? AND ${OF_THE_MOMENT} ORDER BY scope_string LIMIT 1`, after).toArray()[0]?.scope_string ?? null;
}

/** The number of likes of a like log at the moment, and its two numbers on `day`. Every like kept is a valid one (proof-log.ts, `acceptLike`), and stays so (spec/like.md, "Verifying a like"). */
function countOf(sql: SqlStorage, scopeString: string, day: Day): { likes: number; count: LikeCount } {
  const likes: { scopedId: string; date: Day; valid: true }[] = [];
  for (const row of sql.exec<{ scoped_id: string; date: string }>(`SELECT scoped_id, date FROM likes WHERE scope_string = ? AND ${OF_THE_MOMENT}`, scopeString)) {
    const date = parseDay(row.date);
    if (date === null) throw new Error("likes: a date is not a date");
    likes.push({ scopedId: row.scoped_id, date, valid: true });
  }
  return { likes: likes.length, count: countLikes(likes, day) };
}

/** Writes the `likes` lines a like log has at the moment as its files in `directory`, each read back and compared byte for byte. Returns the files, as `likes.json` lists them. */
async function writeLikeLog(sql: SqlStorage, bucket: FileBucket, directory: string, scopeString: string, likes: number): Promise<LikeLogFile[]> {
  const files: LikeLogFile[] = [];
  let last = { scopedId: "", n: 0 };
  for (let before = 0; before < likes; before += LINES_PER_FILE) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    const lines: string[] = [];
    for (const row of sql.exec<{ scoped_id: string; n: number; line: string }>(`SELECT scoped_id, n, line FROM likes WHERE scope_string = ? AND (scoped_id, n) > (?, ?) AND ${OF_THE_MOMENT} ORDER BY scoped_id, n LIMIT ?`, scopeString, last.scopedId, last.n, LINES_PER_FILE)) {
      lines.push(row.line);
      last = { scopedId: row.scoped_id, n: row.n };
    }
    if (lines.length !== Math.min(LINES_PER_FILE, likes - before)) throw new Error("the stored likes are not as many as were counted");
    const name = likeLogFileName(before);
    files.push({ name, sha256: await writeAndReadBack(bucket, directory + name, new TextEncoder().encode(lines.join("")), DAILY_JSON_LINES) });
  }
  return files;
}
