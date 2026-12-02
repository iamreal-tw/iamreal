// The likes the back end keeps (ADR-0042; spec/like.md): a table of the
// proof log's object, apart from everything of the proof log. No record,
// card state, view or published file of the proof log is read or written
// for a like, and a like's scoped ID is of the like scope of one card face:
// it is no card's scoped ID in the proof log, and not the same card's in
// the like scope of another face (spec/scoped-id.md).
//
// What a row holds is the like's line and what is read from that line, and
// no more:
//
// - no time. A like has a date, the one in its challenge, and that is in
//   the line;
// - no order among the likes of different cards, and none among the likes
//   of different faces. `n` counts the likes of one scoped ID in one like
//   scope, 1 for the first: the order the published like log needs
//   (spec/like.md, "The like log"), and all of it. The table is WITHOUT
//   ROWID, so SQLite keeps no number of its own that would give the order
//   the rows were written in;
// - nothing of the request: no request ID, no IP address, no card proof
//   device ID.
//
// So nothing here says which entry of the connection log (connection-log.ts)
// brought a like, or which likes of two faces one card sent. What the back
// end does not keep is not what it could not have kept: it reads the like
// and the request together when one comes in (ADR-0042, Consequences).
import { type Like, likeLine, readLikeLine } from "iamreal-protocol/like.ts";
import { parseChallenge } from "iamreal-protocol/challenge.ts";
import { formatDay } from "iamreal-protocol/date.ts";

/**
 * likes: one row per like kept. `scope_string` is its like scope string,
 * which says which card face it is of; `scoped_id` the card's scoped ID in
 * that like scope; `n` which of that scoped ID's likes in that like scope
 * it is, from 1, in the order they were received; `date` (`YYYY-MM-DD`, the
 * date of its challenge) is read from the line, for the limit of a day;
 * `line` is its line of the like log, the LF included. A row is never
 * changed or deleted. The table came after the others, with SCHEMA_VERSION
 * unchanged (proof-log.ts).
 */
export const LIKE_TABLE = `CREATE TABLE IF NOT EXISTS likes (
     scope_string TEXT    NOT NULL,
     scoped_id    TEXT    NOT NULL,
     n            INTEGER NOT NULL,
     date         TEXT    NOT NULL,
     line         TEXT    NOT NULL,
     PRIMARY KEY (scope_string, scoped_id, n)
   ) WITHOUT ROWID`;

/**
 * The tables of the monthly vote on card faces, which likes replaced before
 * the vote was ever taken on the production site (ADR-0042, rewritten
 * 2026-12-02): dropped from an object that has them, with the ballots a
 * test site had kept (#798). Nothing reads them.
 */
export const RETIRED_BALLOT_TABLES = ["DROP TABLE IF EXISTS ballots", "DROP TABLE IF EXISTS ballot_counts", "DROP TABLE IF EXISTS ballots_counted"];

/** How many likes of this scoped ID the table has in this like scope, and how many of them with this date. */
export function likesOf(sql: SqlStorage, scopeString: string, scopedId: string, date: string): { all: number; onDate: number } {
  const { total, on_date } = sql.exec<{ total: number; on_date: number | null }>("SELECT COUNT(*) AS total, SUM(date = ?) AS on_date FROM likes WHERE scope_string = ? AND scoped_id = ?", date, scopeString, scopedId).one();
  return { all: total, onDate: on_date ?? 0 };
}

/**
 * Keeps a like as the `n`th of its scoped ID in its like scope. Throws if
 * its line is not a well-formed line of that like log, as anyone reading
 * the published file will check it (spec/like.md, "The line"), or if the
 * scoped ID already has an `n`th.
 */
export function keepLike(sql: SqlStorage, like: Like, n: number): void {
  const line = likeLine(like);
  const date = parseChallenge(like.challenge);
  if (date === null || readLikeLine(like.scopeString, line) === null) throw new Error("the like's line is not a well-formed line of its like log");
  sql.exec("INSERT INTO likes (scope_string, scoped_id, n, date, line) VALUES (?, ?, ?, ?, ?)", like.scopeString, like.scopedId, n, formatDay(date), line);
}
