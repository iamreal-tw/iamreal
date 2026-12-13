// The studio's routes (index.ts): every path there is, and nothing else. The
// Worker answers a method and a path only if they are here, and
// test/studio.test.ts goes through each, so a route cannot be added without
// the test listing it. This file holds no code of the routes, so that the
// test reads it without the Worker's runtime.

/** One route. */
export interface StudioRoute {
  readonly method: "GET" | "POST";
  /** Its path. `:work` in it is the ID of a work (work.ts), and of no other form. */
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
  { method: "GET", path: "/", changes: false, code: false, what: "the designer's own page, by the session's cookie: the account, and once its Threads account is confirmed its works and the form that uploads one; without a session, to the login page (303)" },
  { method: "GET", path: "/account", changes: false, code: false, what: "the signed-in designer's account settings" },
  { method: "GET", path: "/account/email", changes: false, code: false, what: "the form for a new email" },
  { method: "POST", path: "/account/email", changes: true, code: true, what: "mails a code to the available new email" },
  { method: "POST", path: "/account/email/code", changes: true, code: true, what: "checks the new email's code, moves the account, and mails the previous email" },
  { method: "GET", path: "/account/delete", changes: false, code: false, what: "the confirmation page for account deletion" },
  { method: "POST", path: "/account/delete", changes: true, code: false, what: "deletes the signed-in designer's account on confirmation" },
  { method: "GET", path: "/signup", changes: false, code: false, what: "the sign-up form" },
  { method: "POST", path: "/signup", changes: true, code: true, what: "signs up: `email`, `threads`; mails a code and answers the page that takes it" },
  { method: "POST", path: "/threads", changes: true, code: false, what: "requests Threads confirmation for a legacy account without a username" },
  { method: "POST", path: "/threads/code", changes: true, code: false, what: "replaces the signed-in designer's pending Threads code" },
  { method: "GET", path: "/copy-registration.js", changes: false, code: false, what: "the script that copies the registration message" },
  { method: "GET", path: "/threads/change", changes: false, code: false, what: "the form for a designer to change their confirmed Threads username" },
  { method: "POST", path: "/threads/change", changes: true, code: false, what: "takes `revision` and `threads` to request, renew or cancel a confirmation, or retry publication after confirmation" },
  { method: "GET", path: "/login", changes: false, code: false, what: "the login form" },
  { method: "POST", path: "/login", changes: true, code: true, what: "asks for a code: `email`; mails one, or to an email with no account the mail that says so, and answers the page that takes a code, the same for both" },
  { method: "POST", path: "/login/code", changes: true, code: true, what: "tries a code: `email`, `code` (and `threads` for sign-up); on success sets the session's cookie and goes to the designer's page (303) or shows the one-time notice to a retained test account (200)" },
  { method: "POST", path: "/logout", changes: true, code: false, what: "ends the session and clears its cookie; to the login page (303)" },
  { method: "GET", path: "/works/upload", changes: false, code: false, what: "the designer's remaining draft places and daily uploads, and the result of the optional `operation`" },
  { method: "POST", path: "/works", changes: true, code: false, what: "adds a work (`multipart/form-data` with `picture` and optional `series` and `series_name`); with an `operation` query parameter, returns its JSON result and creates at most one draft, otherwise redirects to the work or shows why the file was refused" },
  { method: "GET", path: "/works/:work", changes: false, code: false, what: "a work's page, including automatic reconciliation of outstanding operations and lookup of a copy receipt" },
  { method: "POST", path: "/works/:work", changes: true, code: false, what: "saves the settings of an editable work: `name`, `appearance` (none, light, standard, deep, ink), `subject` (none or more), `series` (none, new, or a series ID), `series_name` when new; selects the saved appearance’s contrast measurements; with JSON Accept it requires the current revision and returns the saved contrast and frames, otherwise redirects (303)" },
  { method: "POST", path: "/works/:work/picture", changes: true, code: false, what: "replaces an editable work's picture (`multipart/form-data`, field `picture`) and keeps its settings; with JSON Accept, requires the current `revision` query parameter and returns the updated picture version and checks or a reason for refusal; otherwise redirects (303) or shows why the file is not taken" },
  { method: "POST", path: "/works/:work/delete", changes: true, code: false, what: "deletes the designer’s draft or returned work at `revision` if `confirm` is yes; back to the wall with its optional `state` filter (303)" },
  { method: "GET", path: "/works/:work/submit", changes: false, code: false, what: "the page that submits a work: the summary, the terms, and both required checkboxes; to the work's page (303) while it cannot be submitted" },
  { method: "POST", path: "/works/:work/submit", changes: true, code: false, what: "submits the saved work: `rights` and `agree` must both be yes, `terms` the SHA-256 of the terms and `revision` the work's that the page showed; to its page (303)" },
  { method: "GET", path: "/works/:work/topics", changes: false, code: false, what: "review the open topics of a listed work" },
  { method: "POST", path: "/works/:work/topics", changes: true, code: false, what: "change only the listed work's open topics" },
  { method: "GET", path: "/works/:work/series", changes: false, code: false, what: "choose a series or review a group rename" },
  { method: "POST", path: "/works/:work/series", changes: true, code: false, what: "change a membership or series name" },
  { method: "GET", path: "/works/:work/rename", changes: false, code: false, what: "review the current name of a listed work" },
  { method: "POST", path: "/works/:work/rename", changes: true, code: false, what: "rename the listed work" },
  { method: "GET", path: "/works/:work/relist", changes: false, code: false, what: "review the original work and the current terms after voluntary removal" },
  { method: "POST", path: "/works/:work/relist", changes: true, code: false, what: "confirm a new grant to relist the work" },
  { method: "POST", path: "/works/:work/copy", changes: true, code: false, what: "copies the owner's currently listed original into a draft, once per operation" },
  { method: "POST", path: "/works/:work/takedown", changes: true, code: false, what: "unlists the designer's work or mails the maintainers a request in the review flow" },
  { method: "POST", path: "/works/:work/withdraw", changes: true, code: false, what: "returns a work in review to draft at the `revision` the page showed; to its page (303)" },
  { method: "GET", path: "/works/:work/short.png", changes: false, code: false, what: "the card of a short account on the work" },
  { method: "GET", path: "/works/:work/long.png", changes: false, code: false, what: "the card of an account of 30 characters on the work" },
  { method: "GET", path: "/works/:work/copy.png", changes: false, code: false, what: "the owner’s resized artwork for the HTML preview" },
  { method: "GET", path: "/works/:work/original.png", changes: false, code: false, what: "the owner's full-sized artwork for an editable work, only at the current `picture` version" },
  { method: "GET", path: "/works/:work/thumbnail.png", changes: false, code: false, what: "the work, small" },
  { method: "GET", path: "/guidelines", changes: false, code: false, what: "the public card face design guidelines" },
  { method: "GET", path: "/guidelines/none.png", changes: false, code: false, what: "the official example card with the none shade" },
  { method: "GET", path: "/guidelines/light.png", changes: false, code: false, what: "the official example card with the light shade" },
  { method: "GET", path: "/guidelines/standard.png", changes: false, code: false, what: "the official example card with the standard shade" },
  { method: "GET", path: "/guidelines/deep.png", changes: false, code: false, what: "the official example card with the deep shade" },
  { method: "GET", path: "/guidelines/lily.png", changes: false, code: false, what: "the official example card with dark ink, or a bundled comparison picture named by artwork" },
  { method: "GET", path: "/guidelines/low-contrast.svg", changes: false, code: false, what: "the low-contrast illustration" },
  { method: "GET", path: "/guidelines/assurance.svg", changes: false, code: false, what: "the implied-assurance illustration" },
  { method: "GET", path: "/studio.css", changes: false, code: false, what: "the studio's style sheet" },
  { method: "GET", path: "/editor.js", changes: false, code: false, what: "the studio editor’s browser script" },
  { method: "GET", path: "/trial", changes: false, code: false, what: "a public, browser-only card preview" },
  { method: "GET", path: "/trial.js", changes: false, code: false, what: "the local preview script" },
  { method: "GET", path: "/trial.css", changes: false, code: false, what: "the local preview layout" },
] as const satisfies readonly StudioRoute[];

/** A route as `<method> <path>`, the key of its answer (index.ts, ANSWERS). */
type KeyOf<R> = R extends { readonly method: infer M extends string; readonly path: infer P extends string } ? `${M} ${P}` : never;
export type RouteKey = KeyOf<(typeof STUDIO_ROUTES)[number]>;

/** The ID of a work in a path (accounts.ts, `addWork`). */
const WORK = "[0-9a-f]{32}";

/** Whether `pathname` is `path`, the path of a route here or of the review pages' (review/routes.ts): the ID of the work it names, "" for a path that names none; null if it is not. */
export function workOf(path: string, pathname: string): string | null {
  const m = new RegExp(`^${path.replaceAll(".", "\\.").replace(":work", `(${WORK})`)}$`).exec(pathname);
  return m === null ? null : (m[1] ?? "");
}

/** The route of a request, with the ID of the work its path names, "" where it names none; null if there is none. */
export function routeOf(method: string, pathname: string): { readonly route: StudioRoute; readonly key: RouteKey; readonly work: string } | null {
  for (const route of STUDIO_ROUTES) {
    if (route.method !== method) continue;
    const work = workOf(route.path, pathname);
    if (work !== null) return { route, key: `${route.method} ${route.path}` as RouteKey, work };
  }
  return null;
}
