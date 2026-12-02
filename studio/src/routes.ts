// The studio's routes (index.ts): every path there is, and nothing else. The
// Worker answers a method and a path only if they are here, and
// test/studio.test.ts goes through each, so a route cannot be added without
// the test listing it. This file holds no code of the routes, so that the
// test reads it without the Worker's runtime.

/** One route. */
export interface StudioRoute {
  readonly method: "GET" | "POST";
  readonly path: string;
  /** Whether it changes something: only the studio's own page may ask (index.ts, `fromThisSite`). */
  readonly changes: boolean;
  /** Whether it asks for a code or tries one: counted in the class of its own (limits.ts). */
  readonly code: boolean;
  /** What it answers, in a few words. */
  readonly what: string;
}

/** Every route of the studio. */
export const STUDIO_ROUTES = [
  { method: "GET", path: "/", changes: false, code: false, what: "the designer's own page, by the session's cookie: the account and its state; without a session, to the login page (303)" },
  { method: "GET", path: "/signup", changes: false, code: false, what: "the sign-up form" },
  { method: "POST", path: "/signup", changes: true, code: true, what: "signs up: `email`, `name`, `link`; mails a code and answers the page that takes it" },
  { method: "GET", path: "/login", changes: false, code: false, what: "the login form" },
  { method: "POST", path: "/login", changes: true, code: true, what: "asks for a code: `email`; mails one, or to an email with no account the mail that says so, and answers the page that takes a code, the same for both" },
  { method: "POST", path: "/login/code", changes: true, code: true, what: "tries a code: `email`, `code` (and `name`, `link` when the page came of the sign-up form, to show again); sets the session's cookie and goes to the designer's page (303), or answers the page again" },
  { method: "POST", path: "/logout", changes: true, code: false, what: "ends the session and clears its cookie; to the login page (303)" },
  { method: "GET", path: "/studio.css", changes: false, code: false, what: "the studio's style sheet" },
] as const satisfies readonly StudioRoute[];

/** A route as `<method> <path>`, the key of its answer (index.ts, ANSWERS). */
type KeyOf<R> = R extends { readonly method: infer M extends string; readonly path: infer P extends string } ? `${M} ${P}` : never;
export type RouteKey = KeyOf<(typeof STUDIO_ROUTES)[number]>;
