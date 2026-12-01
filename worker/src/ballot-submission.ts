// Reading the body of `POST /api/v1/ballots` (docs/api/ballots.md, "Reading
// the request"): the fields of a ballot (spec/ballot.md, "Fields"), and
// which of `malformed` and `scope` a body that is not one gets. Nothing here
// asks an object, and a ballot that ends here does not count towards the
// challenge's five.
//
// A body with any key beside the eight is `malformed`: a ballot carries no
// card proof device ID (ADR-0042), and one that came with one is not read
// as a ballot without it.
import { type Ballot, ballotFieldsProblem } from "iamreal-protocol/ballot.ts";
import { formatDay, taiwanDay } from "iamreal-protocol/date.ts";
import { voteScopeMonth } from "iamreal-protocol/vote-scope.ts";
import { readStrings } from "./json.ts";
import type { ProofLogKind } from "./settings.ts";

/** The month it is in Taiwan at `epochMs`, `YYYY-MM`: the month whose vote scope takes ballots then (ADR-0042). */
export const monthInTaiwan = (epochMs: number): string => formatDay(taiwanDay(epochMs)).slice(0, 7);

/** The keys of the body, as the document spells them, and the field each is. */
const KEYS = [
  ["scope_string", "scopeString"],
  ["scoped_id", "scopedId"],
  ["face", "face"],
  ["challenge", "challenge"],
  ["issuer", "issuer"],
  ["smt_root", "smtRoot"],
  ["circuit", "circuit"],
  ["proof", "proof"],
] as const;

/**
 * The ballot a body is, for the site of the proof log `kind`, or the code
 * it is refused with. In the document's order:
 *
 *   1. not one JSON object with exactly the eight keys, each once, every
 *      value a string: `malformed`;
 *   2. a scope string that is not a vote scope string of this site (a test
 *      site takes `iamreal-test`'s, the production site `iamreal`'s, and
 *      neither the other's): `scope`;
 *   3. any other field not in its format: `malformed`.
 *
 * Which month the vote scope is of is not looked at here (api.ts).
 */
export function readBallot(kind: ProofLogKind, text: string): Ballot | "malformed" | "scope" {
  const strings = readStrings(
    text,
    KEYS.map(([key]) => key),
  );
  if (strings === null) return "malformed";
  const ballot = Object.fromEntries(KEYS.map(([key, field]) => [field, strings[key]])) as unknown as Ballot;
  if (voteScopeMonth(kind, ballot.scopeString) === null) return "scope";
  return ballotFieldsProblem(ballot.scopeString, ballot) === null ? ballot : "malformed";
}
