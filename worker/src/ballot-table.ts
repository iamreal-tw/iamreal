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
import { formatDay } from "iamreal-protocol/date.ts";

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
