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
  /** Its path. `:work` in it is the ID of a work, as in ../routes.ts. */
  readonly path: string;
  /** Whether it changes something: only the review pages themselves may ask (../index.ts, `fromThisSite`). */
  readonly changes: boolean;
  /**
   * Who may ask it: a maintainer, who logged in through Access. No route is
   * the AI's: the pages show designers' emails, which only the maintainers
   * and the designer see (design/copy/privacy/, "設計師的帳號"). A service
   * token's JWT is answered 403 on every one.
   */
  readonly who: readonly Who[];
  /** What it answers, in a few words. */
  readonly what: string;
}

/** Every route of the review pages. */
export const REVIEW_ROUTES = [
  { method: "GET", path: "/admin/", changes: false, who: ["maintainer"], what: "redirects to the works in review" },
  { method: "GET", path: "/admin/admin.css", changes: false, who: ["maintainer"], what: "the stylesheet shared with the back end's admin" },
  { method: "GET", path: "/admin/review.js", changes: false, who: ["maintainer"], what: "the studio’s confirmation dialogs and list refresh" },
  { method: "GET", path: "/admin/designers", changes: false, who: ["maintainer"], what: "the designers: each one's email, Threads username and designer number, with the button that disables the account; and how many emails are disabled" },
  { method: "POST", path: "/admin/designers/disable", changes: true, who: ["maintainer"], what: "disables the listed `designer` matching `email` and `threads`, and `confirm` must be yes; the account is deleted and its email's hash kept; 303 to the designers" },
  { method: "GET", path: "/admin/registrations", changes: false, who: ["maintainer"], what: "the active Threads confirmation requests and their codes" },
  { method: "POST", path: "/admin/registrations/confirm", changes: true, who: ["maintainer"], what: "confirms the matching current request, assigns the Threads name and mails the designer" },
  { method: "POST", path: "/admin/registrations/reject", changes: true, who: ["maintainer"], what: "rejects the matching current request and invalidates its code" },
  { method: "GET", path: "/admin/works", changes: false, who: ["maintainer"], what: "the works in review, the ones submitted first first: each one's name, its designer's name and when it was submitted; and the ones that are approved and not listed yet, with the button that asks again" },
  { method: "GET", path: "/admin/works/:work", changes: false, who: ["maintainer"], what: "a work in review: whose it is, how well its words can be read, the card of two accounts on it, its picture, and the forms that approve it and return it" },
  { method: "GET", path: "/admin/works/:work/picture.png", changes: false, who: ["maintainer"], what: "the picture of a work in review, whole" },
  { method: "GET", path: "/admin/works/:work/short.png", changes: false, who: ["maintainer"], what: "the card of a short account on it" },
  { method: "GET", path: "/admin/works/:work/long.png", changes: false, who: ["maintainer"], what: "the card of an account of 30 characters on it" },
  { method: "GET", path: "/admin/works/:work/thumbnail.png", changes: false, who: ["maintainer"], what: "it, small" },
  { method: "GET", path: "/admin/works/:work/small.png", changes: false, who: ["maintainer"], what: "its comment card" },
  { method: "POST", path: "/admin/works/:work/approve", changes: true, who: ["maintainer"], what: "approves a work in review: `subject` (one or more), `code` (may be empty), `revision` the one the page showed; the back end lists it and the designer is mailed; 303 to the works, or the page again with what the back end refused" },
  { method: "POST", path: "/admin/works/:work/list", changes: true, who: ["maintainer"], what: "asks the back end again to list an approved work, with what was said when it was approved; mails the designer; 303 to the works" },
  { method: "POST", path: "/admin/works/:work/return", changes: true, who: ["maintainer"], what: "returns a work in review: `revision`, one or more `rule` IDs and/or `reason`; mails the designer; 303 to the works" },
] as const satisfies readonly ReviewRoute[];

/** A route as `<method> <path>`, the key of its answer (index.ts, ANSWERS). */
type KeyOf<R> = R extends { readonly method: infer M extends string; readonly path: infer P extends string } ? `${M} ${P}` : never;
export type ReviewRouteKey = KeyOf<(typeof REVIEW_ROUTES)[number]>;
