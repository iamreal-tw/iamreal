// Retired with ballot.ts: moved here from protocol/ until the back end takes
// likes instead (#798), which removes it.
//
// Vote scope strings (the former "Vote scopes" of spec/scope.md): one scope a
// month for the vote on card faces, from 2026-12. A card's scoped ID there
// is unrelated to its scoped ID in the public proof log and in any other
// month. No proof log accepts a vote scope string (scope.ts).

/** Whose ballots a ballot log holds: the production site's or a test site's. */
export type BallotLog = "production" | "test";

/** The name a vote scope string starts with, for each kind of ballot log. */
const NAMES: Readonly<Record<BallotLog, string>> = Object.freeze({ production: "iamreal", test: "iamreal-test" });

/** The first and the last month that has a vote scope. Challenge dates end with 2049 (spec/challenge.md). */
export const FIRST_VOTE_MONTH = "2026-12";
export const LAST_VOTE_MONTH = "2049-12";

/** True if `month` is `YYYY-MM`, a month from FIRST_VOTE_MONTH to LAST_VOTE_MONTH. */
export function isVoteMonth(month: string): boolean {
  if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month) || month.length !== 7) return false;
  return month >= FIRST_VOTE_MONTH && month <= LAST_VOTE_MONTH;
}

/** The vote scope string a card signs for `ballotLog` in `month` (`YYYY-MM`): 31 bytes. Throws if the month has no vote scope. */
export function voteScopeOf(ballotLog: BallotLog, month: string): string {
  if (!isVoteMonth(month)) throw new Error("not a month with a vote scope");
  return `${NAMES[ballotLog]}:faces-${month}:0`.padEnd(31, "_");
}

/** The month (`YYYY-MM`) of `scopeString` if it is a vote scope string of `ballotLog`, in its exact spelling; null otherwise. */
export function voteScopeMonth(ballotLog: BallotLog, scopeString: string): string | null {
  const prefix = `${NAMES[ballotLog]}:faces-`;
  if (!scopeString.startsWith(prefix)) return null;
  const month = scopeString.slice(prefix.length, prefix.length + 7);
  return isVoteMonth(month) && voteScopeOf(ballotLog, month) === scopeString ? month : null;
}
