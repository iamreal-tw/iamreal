// What the proof log's object once kept for interfaces the back end no
// longer has (#913; the monthly vote on card faces before that, #798), and
// for the hold on card proofs while a CRL's tree was built (#2076): the
// names are here and nowhere else, and nothing reads the tables.
//
// An object that has them drops them when it next starts, with the rows a
// test site had kept; one that never had them is left as it is, and
// starting again changes nothing more. SCHEMA_VERSION (proof-log.ts) is
// unchanged: it says how the tables this build reads were made, and none of
// those is touched. What is dropped is the object's storage as it is now;
// a Durable Object's storage can be put back to a moment of the last 30
// days (docs/challenge-card-state-settings.md, "Durable Object 裡存的").

/** The tables that are dropped: `challenge_uses`, which said what a challenge was first submitted as while a challenge could be something else than a record's, those of what was submitted so, and `crl_tree_pending`, the CRLs whose trees were not built yet. */
const RETIRED_TABLES = ["likes", "like_counts", "like_publication", "likes_waiting", "ballots", "ballot_counts", "ballots_counted", "challenge_uses", "crl_tree_pending"];

/** The piece of timed work that published what the retired tables held (`retries`, `work`): a failure it left is nobody's to try again. */
const RETIRED_WORK = "likes";

/**
 * Drops the retired tables from an object that has them. `challenges` and
 * `retries` are there already (proof-log.ts, TABLES).
 *
 * A challenge that was submitted, and counted, as something else than a
 * record is deleted first: it was never to be a record's, and without
 * `challenge_uses` nothing else would say so for the ten minutes it has
 * left. Submitted again it is `challenge_unknown`.
 */
export function dropRetiredTables(sql: SqlStorage): void {
  const has = (table: string): boolean => sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?", table).one().n === 1;
  if (has("challenge_uses")) sql.exec("DELETE FROM challenges WHERE challenge IN (SELECT challenge FROM challenge_uses WHERE use <> 'record')");
  for (const table of RETIRED_TABLES) sql.exec(`DROP TABLE IF EXISTS ${table}`);
  sql.exec("DELETE FROM retries WHERE work = ?", RETIRED_WORK);
}
