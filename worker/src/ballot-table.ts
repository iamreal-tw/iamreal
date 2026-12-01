// The ballots the back end keeps (ADR-0042; spec/ballot.md): a table of the
// proof log's object, apart from everything of the proof log. No record,
// card state, view or published file is read or written for a ballot, and a
// ballot's scoped ID is of a vote scope: it is no card's scoped ID in the
// proof log (spec/scoped-id.md).
//
// What a row holds is the ballot's line and what is read from that line,
// and no more:
//
// - no time. A ballot has a date, the one in its challenge, and that is in
//   the line;
// - no order among the ballots of different cards. `n` counts the ballots
//   of one scoped ID in one vote scope, 1 for the first: the order the
//   published ballot log needs (spec/ballot.md, "The ballot log"), and all
//   of it. The table is WITHOUT ROWID, so SQLite keeps no number of its own
//   that would give the order the rows were written in;
// - nothing of the request: no request ID, no IP address, no card proof
//   device ID.
//
// So nothing here says which entry of the connection log (connection-log.ts)
// brought a ballot. What the back end does not keep is not what it could
// not have kept: it reads the ballot and the request together when one
// comes in (ADR-0042, Consequences).
import { type Ballot, ballotLine, readBallotLine } from "iamreal-protocol/ballot.ts";
import { parseChallenge } from "iamreal-protocol/challenge.ts";
import { type Day, formatDay } from "iamreal-protocol/date.ts";
import { type BallotLog, isVoteMonth, voteScopeOf } from "iamreal-protocol/vote-scope.ts";

/**
 * ballots: one row per ballot kept. `scope_string` is its vote scope
 * string, `scoped_id` the card's scoped ID in that vote scope, `n` which of
 * that scoped ID's ballots in that vote scope it is, from 1, in the order
 * they were received; `face` and `date` (`YYYY-MM-DD`, the date of its
 * challenge) are read from the line, for the count of a day and of a face;
 * `line` is its line of the ballot log, the LF included. A row is never
 * changed or deleted. The table came after the others, with SCHEMA_VERSION
 * unchanged (proof-log.ts).
 */
export const BALLOT_TABLE = `CREATE TABLE IF NOT EXISTS ballots (
     scope_string TEXT    NOT NULL,
     scoped_id    TEXT    NOT NULL,
     n            INTEGER NOT NULL,
     face         TEXT    NOT NULL,
     date         TEXT    NOT NULL,
     line         TEXT    NOT NULL,
     PRIMARY KEY (scope_string, scoped_id, n)
   ) WITHOUT ROWID`;

/** How many ballots of this scoped ID the table has in this vote scope, and how many of them with this date. */
export function ballotsOf(sql: SqlStorage, scopeString: string, scopedId: string, date: string): { all: number; onDate: number } {
  const { total, on_date } = sql.exec<{ total: number; on_date: number | null }>("SELECT COUNT(*) AS total, SUM(date = ?) AS on_date FROM ballots WHERE scope_string = ? AND scoped_id = ?", date, scopeString, scopedId).one();
  return { all: total, onDate: on_date ?? 0 };
}

/**
 * Keeps a ballot as the `n`th of its scoped ID in its vote scope. Throws if
 * its line is not a well-formed line of that ballot log, as anyone reading
 * the published file will check it (spec/ballot.md, "The line"), or if the
 * scoped ID already has an `n`th.
 */
export function keepBallot(sql: SqlStorage, ballot: Ballot, n: number): void {
  const line = ballotLine(ballot);
  const date = parseChallenge(ballot.challenge);
  if (date === null || readBallotLine(ballot.scopeString, line) === null) throw new Error("the ballot's line is not a well-formed line of its ballot log");
  sql.exec("INSERT INTO ballots (scope_string, scoped_id, n, face, date, line) VALUES (?, ?, ?, ?, ?, ?)", ballot.scopeString, ballot.scopedId, n, ballot.face, formatDay(date), line);
}

/**
 * The counts of the vote, made once a day (#747, 定了的, 6; #755): what the
 * list of faces gives, never the ballots as they come in.
 *
 * ballot_counts: one row per face that has a ballot counted, for the month
 * of the day's counts (`YYYY-MM`) and the month before it. `votes` is how
 * many scoped IDs of that month's vote scope have their last ballot for the
 * face (spec/ballot.md, "Counting"). A face with none has no row.
 *
 * ballots_counted: one row, the date in Taiwan (`YYYY-MM-DD`) the counts
 * were made on. No row until they are first made.
 *
 * Both are written whole, in one transaction, by `countBallots`; nothing
 * else writes them. Like the ballots, they came after the other tables,
 * with SCHEMA_VERSION unchanged (proof-log.ts).
 */
export const BALLOT_COUNT_TABLES = [
  `CREATE TABLE IF NOT EXISTS ballot_counts (
     month TEXT    NOT NULL,
     face  TEXT    NOT NULL,
     votes INTEGER NOT NULL,
     PRIMARY KEY (month, face)
   ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS ballots_counted (
     id   INTEGER PRIMARY KEY CHECK (id = 1),
     date TEXT    NOT NULL
   )`,
];

/** The counts as last made: of which month, on which date (null if never), each face's count that month and the month before, by code. A face with none is not there. */
export interface BallotCounts {
  readonly month: string;
  readonly countedOn: string | null;
  readonly votes: Readonly<Record<string, number>>;
  readonly monthBefore: Readonly<Record<string, number>>;
}

/** The month before `month`, both `YYYY-MM`. */
export function monthBefore(month: string): string {
  const [year, m] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
  return m === 1 ? `${year - 1}-12` : `${year}-${String(m - 1).padStart(2, "0")}`;
}

/**
 * Makes the counts of `day`, a date in Taiwan: of its month and of the month
 * before it, from every ballot kept so far of the two vote scopes of
 * `ballotLog`, each scoped ID's last ballot counted and no other. A month
 * without a vote scope has no ballot, and counts none. Replaces the counts
 * made before. Not in a transaction of its own: the caller's.
 */
export function countBallots(sql: SqlStorage, ballotLog: BallotLog, day: Day): void {
  const date = formatDay(day);
  sql.exec("DELETE FROM ballot_counts");
  for (const month of [date.slice(0, 7), monthBefore(date.slice(0, 7))]) {
    if (!isVoteMonth(month)) continue;
    sql.exec(
      `INSERT INTO ballot_counts (month, face, votes)
       SELECT ?, face, COUNT(*) FROM ballots AS b
       WHERE scope_string = ? AND n = (SELECT MAX(n) FROM ballots WHERE scope_string = b.scope_string AND scoped_id = b.scoped_id)
       GROUP BY face`,
      month,
      voteScopeOf(ballotLog, month),
    );
  }
  sql.exec("INSERT INTO ballots_counted (id, date) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET date = excluded.date", date);
}

/** The date the counts were last made on, or null. */
export function countedOn(sql: SqlStorage): string | null {
  return sql.exec<{ date: string }>("SELECT date FROM ballots_counted WHERE id = 1").toArray()[0]?.date ?? null;
}

/** The counts as last made; if never, those of `month` (`YYYY-MM`), none for any face. */
export function ballotCounts(sql: SqlStorage, month: string): BallotCounts {
  const date = countedOn(sql);
  const countedMonth = date === null ? month : date.slice(0, 7);
  const counts = (m: string): Record<string, number> => Object.fromEntries(sql.exec<{ face: string; votes: number }>("SELECT face, votes FROM ballot_counts WHERE month = ? ORDER BY face", m).toArray().map((r) => [r.face, r.votes]));
  return { month: countedMonth, countedOn: date, votes: counts(countedMonth), monthBefore: counts(monthBefore(countedMonth)) };
}
