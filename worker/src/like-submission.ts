// Reading the body of `POST /api/v1/likes` (docs/api/likes.md, "Reading the
// request"): the fields of a like (spec/like.md, "Fields"), and which of
// `malformed` and `scope` a body that is not one gets. Nothing here asks an
// object, and a like that ends here does not count towards the challenge's
// five.
//
// A body with any key beside the seven is `malformed`: a like carries no
// card proof device ID (ADR-0042), and one that came with one is not read
// as a like without it. It has no key for the card face either: the like
// scope string says which face it is of.
import { type Like, likeFieldsProblem } from "iamreal-protocol/like.ts";
import { likeScopeFace } from "iamreal-protocol/like-scope.ts";
import { readStrings } from "./json.ts";
import type { ProofLogKind } from "./settings.ts";

/** The keys of the body, as the document spells them, and the field each is. */
const KEYS = [
  ["scope_string", "scopeString"],
  ["scoped_id", "scopedId"],
  ["challenge", "challenge"],
  ["issuer", "issuer"],
  ["smt_root", "smtRoot"],
  ["circuit", "circuit"],
  ["proof", "proof"],
] as const;

/**
 * The like a body is, for the site of the proof log `kind`, with the face
 * ID its like scope string holds; or the code it is refused with. In the
 * document's order:
 *
 *   1. not one JSON object with exactly the seven keys, each once, every
 *      value a string: `malformed`;
 *   2. a scope string that is not a like scope string of this site (a test
 *      site takes `iamreal-test`'s, the production site `iamreal`'s, and
 *      neither the other's): `scope`;
 *   3. any other field not in its format: `malformed`.
 *
 * Whether the face is a listed one is not looked at here (api.ts).
 */
export function readLike(kind: ProofLogKind, text: string): { like: Like; face: string } | "malformed" | "scope" {
  const strings = readStrings(
    text,
    KEYS.map(([key]) => key),
  );
  if (strings === null) return "malformed";
  const like = Object.fromEntries(KEYS.map(([key, field]) => [field, strings[key]])) as unknown as Like;
  const face = likeScopeFace(kind, like.scopeString);
  if (face === null) return "scope";
  return likeFieldsProblem(like.scopeString, like) === null ? { like, face } : "malformed";
}
