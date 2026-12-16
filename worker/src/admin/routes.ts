// The admin's routes (index.ts): every path there is, and nothing else. The
// Worker answers a method and a path on the admin's domain only if they are
// here (index.ts, `routeOf`), and test/admin.test.ts goes through each, so a
// route cannot be added without the test listing it. This file holds no code
// of the routes, so that the test reads it without the Worker's runtime.

import type { Who } from "../access-jwt.ts";

/** Who may ask a route: a maintainer, or the AI by the admin's service token (access.ts, `Identity`). */
export type { Who };

/** One route. */
export interface AdminRoute {
  readonly method: "GET" | "POST";
  /** The path, `{name}` for a feedback's name (feedback-store.ts, NAME), `{n}` for the number of one of its screenshots, 1 to 3 (feedback-limits.ts, SCREENSHOTS_MOST), `{code}` for a face's code (face-list.ts, `isCode`: the form of a code, looser than a face ID, so that the path of any face of the list is read). */
  readonly path: string;
  /** Whether it changes something: only the admin's own page, or the AI, may ask (index.ts, `fromThisSite`). */
  readonly changes: boolean;
  /** Subresources read only by this admin's own page, including read-only requests. */
  readonly sameOrigin?: true;
  /** Who may ask it: the AI may not see a screenshot or delete a feedback (ADR-0041, the table of "AI 用 service token 進來"); anyone else is answered 403. */
  readonly who: readonly Who[];
  /** What it answers, in a few words. */
  readonly what: string;
}

/** Every route of the admin. */
export const ADMIN_ROUTES = [
  { method: "GET", path: "/", changes: false, who: ["maintainer", "ai"], what: "to the overview (303)" },
  { method: "GET", path: "/admin/", changes: false, who: ["maintainer", "ai"], what: "the overview: how many feedback are new, the links to the studio's review pages, whether card proofs are taken, and the feedback that is new or pending; with `?show=` or `?after=`, which the list had here before, and to the AI, to the list (303)" },
  { method: "GET", path: "/admin/admin.css", changes: false, who: ["maintainer", "ai"], what: "the admin's style sheet, at the version its pages write (`?v=`, assets.ts); kept by the browser, any other query is 400" },
  { method: "GET", path: "/admin/accounts", changes: false, who: ["maintainer"], what: "Threads account lookup" },
  { method: "GET", path: "/admin/accounts/app.js", changes: false, sameOrigin: true, who: ["maintainer"], what: "the account lookup's script, at the version its pages write (`?v=`, assets.ts); kept by the browser, any other query is 400" },
  { method: "GET", path: "/admin/accounts/app.css", changes: false, sameOrigin: true, who: ["maintainer"], what: "the account lookup's style sheet, at the version its pages write (`?v=`, assets.ts); kept by the browser, any other query is 400" },
  { method: "GET", path: "/admin/accounts/data", changes: false, sameOrigin: true, who: ["maintainer"], what: "active account settings, or one Threads account and its visible proofs with ?username=" },
  { method: "POST", path: "/admin/accounts/data", changes: true, who: ["maintainer"], what: "preview or apply a checked display request" },
  { method: "GET", path: "/admin/feedback", changes: false, who: ["maintainer", "ai"], what: "the list of feedback: `?show=` filters (open, new, pending, wontfix, done, all); `?before=` pages toward older cases for maintainers; `?after=` keeps the original pagination and the AI list returns names, marks and deletion dates" },
  { method: "GET", path: "/admin/feedback/app.js", changes: false, sameOrigin: true, who: ["maintainer"], what: "the feedback workspace script, at the version its pages write (`?v=`, assets.ts); kept by the browser, any other query is 400" },
  { method: "GET", path: "/admin/feedback/app.css", changes: false, sameOrigin: true, who: ["maintainer"], what: "the feedback workspace stylesheet, at the version its pages write (`?v=`, assets.ts); kept by the browser, any other query is 400" },
  { method: "POST", path: "/admin/feedback/data", changes: true, who: ["maintainer"], what: "changes one mark of one feedback (`name` plus `state`, `replied` or `issue`), or deletes it early (`delete=yes`); 204 on success" },
  { method: "GET", path: "/admin/feedback/{name}", changes: false, who: ["maintainer", "ai"], what: "the feedback workspace with one case selected; to the AI, one feedback as JSON, including how many screenshots it has" },
  { method: "GET", path: "/admin/feedback/{name}/screenshots/{n}", changes: false, who: ["maintainer"], what: "one screenshot of a feedback, as it was received: `image/png` or `image/jpeg`, by the type it was taken as; the maintainer's only: words can be hidden in a picture from who looks at it, and a model reads them" },
  { method: "POST", path: "/admin/feedback/{name}/state", changes: true, who: ["maintainer", "ai"], what: "marks one feedback: `state` (new, pending, wontfix, done), `issues`, `replied` (yes, or none); 303 to the same feedback, to the AI 200 and its marks as JSON" },
  { method: "POST", path: "/admin/feedback/state", changes: true, who: ["maintainer", "ai"], what: "marks one feedback or several, 50 at most, and changes nothing but their state: `name` (one or more), `state` (new, pending, wontfix, done); those that are not there are skipped; 303 to where it was sent from (`show`: a filter of the list, or overview; `after`), which says how many were marked and how many are not there, to the AI 200 and the names of each as JSON" },
  { method: "GET", path: "/admin/card-proofs", changes: false, who: ["maintainer"], what: "the switch that stops taking card proofs: the admin's and the setting CARD_PROOFS_PAUSED, and the form that turns the admin's; the maintainer's only, as turning it is (ADR-0041)" },
  { method: "POST", path: "/admin/card-proofs/pause", changes: true, who: ["maintainer"], what: "previews the change; with `confirm` matching the current switches and input, stops taking card proofs, with `reason` and `pause_reason` (maintenance by default), a line of the public file first (src/card-proofs-switch.ts); 303 to the switch's page" },
  { method: "POST", path: "/admin/card-proofs/resume", changes: true, who: ["maintainer"], what: "previews the change; with `confirm` matching the current switches and input, takes card proofs again, with `reason`, a line of the public file first; 303 to the switch's page" },
  { method: "POST", path: "/admin/card-proofs/change-reason", changes: true, who: ["maintainer"], what: "previews the change; with `confirm` matching the current switches and input, changes the admin's `pause_reason` while its switch is stopped, with `reason`, a line of the public file first; 303 to the switch's page" },
  { method: "GET", path: "/admin/redactions", changes: false, who: ["maintainer"], what: "the form to preview a redaction, the account and the whole anonymous ID typed in it again with `?scoped_id=&username=`" },
  { method: "POST", path: "/admin/redactions/preview", changes: true, who: ["maintainer"], what: "preview every record of one card and account, each published or pending, and what the redaction does; a refusal shows the form again as typed" },
  { method: "POST", path: "/admin/redactions/confirm", changes: true, who: ["maintainer"], what: "confirm the exact records shown in the preview" },
  { method: "POST", path: "/admin/redactions/restore", changes: true, who: ["maintainer"], what: "restore the complete pair with independently checked openings" },
  { method: "GET", path: "/admin/display-stops", changes: false, who: ["maintainer"], what: "公文處置: the form to stop display by an official document, and the stops in effect, each with its button to preview lifting it" },
  { method: "POST", path: "/admin/display-stops/stop", changes: true, who: ["maintainer"], what: "previews the stop of one declaration (`proof`, a link or short ID; `username`; `ordinal` when several cards match; `authority`, `reference`); with `version` and `checked=yes`, makes it if the preview is unchanged, a line of the public file first, and shows what was done; `edit=yes` shows the form again as typed" },
  { method: "POST", path: "/admin/display-stops/resume", changes: true, who: ["maintainer"], what: "previews lifting one stop (`stop_id`); with `version` and `checked=yes`, lifts it if the preview is unchanged, a line of the public file first, and shows what was done" },
  { method: "POST", path: "/admin/display-stops/reply", changes: true, who: ["maintainer"], what: "applies a verified reply from an account owner; 303 to the account lookup (帳號顯示管理), where the setting is, or a problem page saying why it was not applied" },
  { method: "GET", path: "/admin/faces", changes: false, who: ["maintainer"], what: "the list of faces (src/faces.ts): every face that was listed, each with its categories, its designer and its series, and what unlists it or lists it again; the maintainer's only, as everything about the faces is" },
  { method: "GET", path: "/admin/faces/app.js", changes: false, sameOrigin: true, who: ["maintainer"], what: "the face grid script, at the version its pages write (`?v=`, assets.ts); kept by the browser, any other query is 400" },
  { method: "GET", path: "/admin/faces/app.css", changes: false, sameOrigin: true, who: ["maintainer"], what: "the face grid and preview styles, at the version its pages write (`?v=`, assets.ts); kept by the browser, any other query is 400" },
  { method: "GET", path: "/admin/faces/history", changes: false, sameOrigin: true, who: ["maintainer"], what: "the recorded listings and private decisions for one face (?code=)" },
  { method: "GET", path: "/admin/faces/list", changes: false, who: ["maintainer"], what: "the official listing form, or the state of a submitted code (?code=) in the admin and public lists" },
  { method: "GET", path: "/admin/faces/{code}/picture", changes: false, who: ["maintainer"], what: "the picture of one face, the copy the pages show: `image/png`" },
  { method: "GET", path: "/admin/faces/{code}/thumbnail", changes: false, who: ["maintainer"], what: "the same, 360 pixels wide, which the admin's pages show; the one answer a browser may keep, for a day" },
  { method: "POST", path: "/admin/faces/list", changes: true, who: ["maintainer"], what: "checks an official face (`multipart/form-data`): `picture`, `code` (empty for one the server makes), `name`, `credit`, `credit_url`, `ink`, `shade`, `licence`, `series`, and one or more `category` values. Returns the preview, code and confirmation digest without storing the upload. Resend the checked fields, assigned code and picture with `confirm` to publish and return to its details" },
  { method: "GET", path: "/admin/faces/{code}/offering", changes: false, who: ["maintainer"], what: "asks before a face's offering is stopped or resumed: how many cards chose it, what stopping does, the version read, and the button; 303 to the face if its offering is not the admin's to change" },
  { method: "POST", path: "/admin/faces/{code}/offering", changes: true, who: ["maintainer"], what: "stops or resumes a face's offering, in no public line: `action` (`stop` or `resume`), `version` (the one the page was read at; another is stale, and the page is shown again); 303 to the face" },
  { method: "GET", path: "/admin/faces/{code}/ban", changes: false, who: ["maintainer"], what: "asks before a face is banned or its ban lifted: how many cards chose it, what they show then, the default face, the row, the public picture and the version read, and for a submission's ban the reason for its designer; 303 to the face if it was taken down before bans" },
  { method: "POST", path: "/admin/faces/{code}/ban", changes: true, who: ["maintainer"], what: "bans a face (`action=ban`, with `reason` for a submission's designer) or lifts its ban (`action=unban`, with `category` if it is in none), a line of the public list file first; `version` as for the offering; 303 to the face" },
  { method: "GET", path: "/admin/faces/{code}/relist", changes: false, who: ["maintainer"], what: "previews an official face taken down before bans and shows its categories, or asks for a category if it has none" },
  { method: "POST", path: "/admin/faces/{code}/relist", changes: true, who: ["maintainer"], what: "lists again an official face taken down before bans, as it was, a line of the public list file first: `category` (the categories it goes into too; one at least if it is in none); 303 to the list" },
  { method: "GET", path: "/admin/face-settings", changes: false, who: ["maintainer"], what: "the settings beside the list: the categories and the row under 你的島民證明, each with its faces in order, the series and the default face" },
  { method: "GET", path: "/admin/face-settings/app.js", changes: false, sameOrigin: true, who: ["maintainer"], what: "the arrangement editor script, at the version its pages write (`?v=`, assets.ts); kept by the browser, any other query is 400" },
  { method: "GET", path: "/admin/face-settings/app.css", changes: false, sameOrigin: true, who: ["maintainer"], what: "the arrangement editor styles, at the version its pages write (`?v=`, assets.ts); kept by the browser, any other query is 400" },
  { method: "GET", path: "/admin/face-settings/data", changes: false, sameOrigin: true, who: ["maintainer"], what: "the current categories, recommendation row and visible card metadata, the default face and the series" },
  { method: "POST", path: "/admin/face-settings/data", changes: true, who: ["maintainer"], what: "merge base and draft with current placements, save all or return the conflicts" },
  { method: "POST", path: "/admin/face-settings/category/submissions", changes: true, who: ["maintainer"], what: "opens or closes a topic for submissions at once, apart from the draft: `code`, `open` (yes or no); JSON of the result" },
  { method: "POST", path: "/admin/face-settings/faces/add", changes: true, who: ["maintainer"], what: "puts faces at the end of a category, or of the row: `category` (a code, or empty for the row), `face` (one or more); 303 to it" },
  { method: "POST", path: "/admin/face-settings/faces/move", changes: true, who: ["maintainer"], what: "moves a face one step in a category, or in the row, past the listed one next to it: `category`, `face`, and `before` or `after` (that one's code); 303 to the face" },
  { method: "POST", path: "/admin/face-settings/faces/drop", changes: true, who: ["maintainer"], what: "takes a face out of a category, or of the row: `category`, `face`; 303 to it" },
  { method: "POST", path: "/admin/face-settings/series", changes: true, who: ["maintainer"], what: "makes a series of the official faces, or names one again: `code` (empty to make one, whose code the server makes), `name`; at once, apart from the draft; JSON of the result" },
  { method: "POST", path: "/admin/face-settings/default", changes: true, who: ["maintainer"], what: "sets the default face: `face`, a code, or empty for the one the Worker draws; at once, apart from the draft; JSON of the result" },
  { method: "GET", path: "/admin/patrol", changes: false, who: ["maintainer"], what: "patrol concerns and decisions for current public versions, beside the one chosen with `?case=` (a face's code): its picture, names, listing and the feedback that mention the face, an older batch of them with `?report-before=`" },
  { method: "GET", path: "/admin/patrol/image", changes: false, who: ["maintainer"], what: "public PNG for the case identified by code and version" },
  { method: "POST", path: "/admin/patrol", changes: true, who: ["maintainer"], what: "record a human decision for one pending version without changing the listing: `code`, `version`, `result` (dismissed or handled); 303 to the case, or 409 saying whether it was closed, its listing changed or it expired" },
] as const satisfies readonly AdminRoute[];

/** A route as `<method> <path>`, the key of its answer (index.ts, ANSWERS). */
type KeyOf<R> = R extends { readonly method: infer M extends string; readonly path: infer P extends string } ? `${M} ${P}` : never;
export type RouteKey = KeyOf<(typeof ADMIN_ROUTES)[number]>;
