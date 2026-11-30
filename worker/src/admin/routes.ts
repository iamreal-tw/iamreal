// The admin's routes (index.ts): every path there is, and nothing else. The
// Worker answers a method and a path on the admin's domain only if they are
// here (index.ts, `routeOf`), and test/admin.test.ts goes through each, so a
// route cannot be added without the test listing it. This file holds no code
// of the routes, so that the test reads it without the Worker's runtime.

/** One route. */
export interface AdminRoute {
  readonly method: "GET" | "POST";
  /** The path, `{name}` for a feedback's name (feedback-store.ts, NAME), `{n}` for the number of one of its screenshots, 1 to 3 (feedback-limits.ts, SCREENSHOTS_MOST). */
  readonly path: string;
  /** Whether it changes something: only the admin's own page may ask (index.ts, `fromThisSite`). */
  readonly changes: boolean;
  /** What it answers, in a few words. */
  readonly what: string;
}

/** Every route of the admin. */
export const ADMIN_ROUTES = [
  { method: "GET", path: "/", changes: false, what: "to the list (303)" },
  { method: "GET", path: "/admin/", changes: false, what: "the list of feedback: `?show=` a filter (open, new, pending, wontfix, done, all; open with none), `?after=` the name the page starts after" },
  { method: "GET", path: "/admin/admin.css", changes: false, what: "the admin's style sheet" },
  { method: "GET", path: "/admin/feedback/{name}", changes: false, what: "one feedback: its text, email, device, screenshots and marks, the form of its marks and the button that deletes it" },
  { method: "GET", path: "/admin/feedback/{name}/screenshots/{n}", changes: false, what: "one screenshot of a feedback, as it was received: `image/png` or `image/jpeg`, by the type it was taken as" },
  { method: "POST", path: "/admin/feedback/{name}/state", changes: true, what: "marks one feedback: `state` (new, pending, wontfix, done), `issues`, `replied` (yes, or none); 303 to its page" },
  { method: "POST", path: "/admin/feedback/{name}/delete", changes: true, what: "deletes one feedback early, with its marks: `confirm` must be yes; 303 to the list" },
  { method: "GET", path: "/admin/card-proofs", changes: false, what: "the switch that stops taking card proofs: the admin's and the setting CARD_PROOFS_PAUSED, and the form that turns the admin's" },
  { method: "POST", path: "/admin/card-proofs/pause", changes: true, what: "stops taking card proofs, with `reason`, a line of the public file first (src/card-proofs-switch.ts); 303 to the switch's page" },
  { method: "POST", path: "/admin/card-proofs/resume", changes: true, what: "takes card proofs again, with `reason`, a line of the public file first; 303 to the switch's page" },
] as const satisfies readonly AdminRoute[];

/** A route as `<method> <path>`, the key of its answer (index.ts, ANSWERS). */
type KeyOf<R> = R extends { readonly method: infer M extends string; readonly path: infer P extends string } ? `${M} ${P}` : never;
export type RouteKey = KeyOf<(typeof ADMIN_ROUTES)[number]>;
