// Who sent a request to the admin (worker/docs/admin.md, "網域和登入"): the
// check of the Access JWT (../access-jwt.ts, which says what is accepted),
// with the Worker's own clock and way to the team domain's keys (`#target`),
// which the test build replaces. The admin's setting (setting.ts) names the
// application the JWT must be of.
import { accessCerts, now } from "#target";
import { accessVerifier } from "../access-jwt.ts";

export type { Identity, Maintainer, ServiceToken } from "../access-jwt.ts";

/**
 * Who sent `request`, by its Access JWT, or null if it is not accepted.
 * Throws only if the team domain's keys cannot be read and none are kept:
 * the admin then answers 500, not that the JWT is wrong.
 */
export const identityOf = accessVerifier({ certs: accessCerts, now, notReadEvent: "admin_access_keys_not_read" });
