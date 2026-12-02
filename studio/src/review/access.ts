// Who sent a request to the review pages (ADR-0043, "審核頁"): the check of
// the Access JWT is the back end's admin's, the same file
// (worker/src/access-jwt.ts, which says what is accepted and touches no
// binding), with the studio's own clock and way to the team domain's keys
// (`#target`), which the test build replaces. The setting `REVIEW`
// (../setting.ts) names the application the JWT must be of: the review
// pages' own, never the admin's.
import { accessCerts, now } from "#target";
import { accessVerifier } from "../../../worker/src/access-jwt.ts";

export type { Identity } from "../../../worker/src/access-jwt.ts";

/**
 * Who sent `request`, by its Access JWT, or null if it is not accepted.
 * Throws only if the team domain's keys cannot be read and none are kept:
 * the review pages then answer 500, not that the JWT is wrong.
 */
export const identityOf = accessVerifier({ certs: accessCerts, now, notReadEvent: "review_access_keys_not_read" });
