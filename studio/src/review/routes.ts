// The review pages' routes (index.ts): every path there is under /admin/,
// and nothing else. The Worker answers a method and a path there only if
// they are here, and test/review.test.ts goes through each, so a route
// cannot be added without the test listing it. This file holds no code of
// the routes, so that the test reads it without the Worker's runtime.
import type { Who } from "../../../worker/src/access-jwt.ts";

export type { Who };

/** One route. */
export interface ReviewRoute {
  readonly method: "GET" | "POST";
  readonly path: string;
  /** Whether it changes something: only the review pages themselves may ask (../index.ts, `fromThisSite`). */
  readonly changes: boolean;
  /**
   * Who may ask it: a maintainer, who logged in through Access. No route is
   * the AI's: the pages show designers' emails, which only the maintainers
   * and the designer see (design/copy/privacy.md, "設計師的帳號"). A service
   * token's JWT is answered 403 on every one.
   */
  readonly who: readonly Who[];
  /** What it answers, in a few words. */
  readonly what: string;
}

/** Every route of the review pages. */
export const REVIEW_ROUTES = [
  { method: "GET", path: "/admin/", changes: false, who: ["maintainer"], what: "the sign-ups that wait: each one's email, name, link and when it is deleted, with the buttons that approve it and that do not" },
  { method: "GET", path: "/admin/designers", changes: false, who: ["maintainer"], what: "the approved designers: each one's email, name and link, with the button that disables the account; and how many emails are disabled" },
  { method: "POST", path: "/admin/signups/approve", changes: true, who: ["maintainer"], what: "approves a sign-up that waits: `email`; mails the designer; 303 to the sign-ups" },
  { method: "POST", path: "/admin/signups/reject", changes: true, who: ["maintainer"], what: "does not approve a sign-up that waits: `email`; the account is deleted and no mail is sent; 303 to the sign-ups" },
  { method: "POST", path: "/admin/designers/disable", changes: true, who: ["maintainer"], what: "disables an account: `email`, and `confirm` must be yes; the account is deleted and its email's hash kept; 303 to the designers" },
] as const satisfies readonly ReviewRoute[];

/** A route as `<method> <path>`, the key of its answer (index.ts, ANSWERS). */
type KeyOf<R> = R extends { readonly method: infer M extends string; readonly path: infer P extends string } ? `${M} ${P}` : never;
export type ReviewRouteKey = KeyOf<(typeof REVIEW_ROUTES)[number]>;
