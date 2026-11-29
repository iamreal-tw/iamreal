// The admin (ADR-0041, "管理後台"; README.md, "管理後台"): the maintainers'
// pages, on a domain of their own (the setting `ADMIN`, setting.ts) with
// Cloudflare Access in front. The Worker hands a request to this module when
// its host is that domain, before it looks at the path (src/index.ts); on that
// domain there is nothing but this. On every other domain a path under
// /admin/ is 404 (`isAdminPath`).
//
// Every request is answered in this order, whatever its path:
//
//   1. The setting is in its form, or 500.
//   2. Its Access JWT is a maintainer's (access.ts), or 403.
//   3. Its method and path are a route of ADMIN_ROUTES, or 404.
//   4. A route that changes something takes only a request this domain's own
//      page sent, by `Sec-Fetch-Site` and `Origin` (`fromThisSite`), or 403:
//      another site cannot press a button for a maintainer who is logged in.
//   5. The route's answer.
//
// ADMIN_ROUTES is every path there is; test/admin.test.ts goes through each
// of them, and fails when one is added here that it does not list. Nothing
// here writes the connection log or counts anything, and no per-IP limit is
// counted: Access is in front, and the requests are the maintainers'.
import { now } from "#target";
import { EVERY_RESPONSE, ADMIN_HEADERS } from "../headers.ts";
import { identityOf } from "./access.ts";
import { ISSUE, MOST_ISSUES, type Marks, NAME, STATES, type State, deleteFeedback, listFeedback, markFeedback, openingOf, readFeedbackOf } from "./feedback-store.ts";
import { ADMIN_CSS, FILTERS, feedbackPage, listPage, problemPage } from "./pages.ts";
import { type AdminSetting, adminSettingOf, adminSettingProblem } from "./setting.ts";

export { isAdminHost } from "./setting.ts";

/** Whether `pathname` is one of the admin's own, which every other domain answers 404 for. */
export const isAdminPath = (pathname: string): boolean => pathname === "/admin" || pathname.startsWith("/admin/");

/** How many feedback one page of the list shows. */
export const LIST_PAGE = 50;
/** How many characters of a feedback's text the list shows. */
const OPENING_CHARS = 80;
/** The largest form read, in bytes: four fields, the issues the longest. */
const MAX_FORM_BYTES = 4096;

interface Asked {
  readonly request: Request;
  readonly url: URL;
  readonly env: Env;
  readonly setting: AdminSetting;
  /** The feedback's name, for a route with `{name}`. */
  readonly name: string;
}

interface Route {
  readonly method: "GET" | "POST";
  /** The path, `{name}` for a feedback's name (feedback-store.ts, NAME). */
  readonly path: string;
  /** Whether it changes something: only this domain's own page may ask (`fromThisSite`). */
  readonly changes: boolean;
  /** What it does, in a few words. */
  readonly what: string;
  answer(asked: Asked): Promise<Response>;
}

const answer = (status: number, headers: Record<string, string>, body: string | null): Response => new Response(body, { status, headers: { ...headers, ...ADMIN_HEADERS, ...EVERY_RESPONSE } });
const text = (status: number, body: string): Response => answer(status, { "Content-Type": "text/plain; charset=utf-8" }, body);
const page = (status: number, body: string): Response => answer(status, { "Content-Type": "text/html; charset=utf-8" }, body);
const seeOther = (location: string): Response => answer(303, { Location: location }, null);

/** The form a page sent, or null if it is too large or not a form. */
async function formOf(request: Request): Promise<URLSearchParams | null> {
  if (!(request.headers.get("Content-Type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return null;
  const declared = request.headers.get("Content-Length");
  if (declared !== null && !(Number(declared) <= MAX_FORM_BYTES)) return null;
  const body = await request.text();
  if (new TextEncoder().encode(body).length > MAX_FORM_BYTES) return null;
  return new URLSearchParams(body);
}

/** The issues as a maintainer typed them, `12, 34` or `#12 #34`: each once, in ascending order; null if one is not a number of an issue. */
function readIssues(typed: string): number[] | null {
  const parts = typed.split(/[\s,，、]+/).filter((p) => p !== "").map((p) => p.replace(/^#/, ""));
  if (!parts.every((p) => ISSUE.test(p))) return null;
  return [...new Set(parts.map(Number))].sort((a, b) => a - b);
}

/** Every route of the admin. */
export const ADMIN_ROUTES: readonly Route[] = [
  {
    method: "GET",
    path: "/",
    changes: false,
    what: "to the list (303)",
    answer: async () => seeOther("/admin/"),
  },
  {
    method: "GET",
    path: "/admin/",
    changes: false,
    what: "the list of feedback: `?show=` a filter (open, new, pending, wontfix, done, all; open with none), `?after=` the name the page starts after",
    answer: async ({ url, env, setting }) => {
      const show = url.searchParams.get("show") ?? "open";
      const filter = FILTERS.find((f) => f.show === show);
      if (filter === undefined) return text(404, "not found\n");
      const after = url.searchParams.get("after");
      if (after !== null && !NAME.test(after)) return text(404, "not found\n");
      const shown = (await listFeedback(env.CONNECTION_LOG)).filter((l) => filter.states.includes(l.marks.state));
      const rest = after === null ? shown : shown.filter((l) => l.name > after);
      const onPage = rest.slice(0, LIST_PAGE);
      const items = await Promise.all(onPage.map(async (l) => ({ ...l, opening: await openingOf(env.CONNECTION_LOG, l.name, OPENING_CHARS) })));
      const next = rest.length > LIST_PAGE ? `/admin/?${new URLSearchParams({ ...(show !== "open" && { show }), after: onPage[onPage.length - 1]!.name })}` : null;
      return page(200, listPage(setting.host, filter, shown.length, items, next, now()));
    },
  },
  {
    method: "GET",
    path: "/admin/admin.css",
    changes: false,
    what: "the admin's style sheet",
    answer: async () => answer(200, { "Content-Type": "text/css; charset=utf-8" }, ADMIN_CSS),
  },
  {
    method: "GET",
    path: "/admin/feedback/{name}",
    changes: false,
    what: "one feedback: its text, email, device and marks, the form of its marks and the button that deletes it",
    answer: async ({ env, setting, name }) => {
      const f = await readFeedbackOf(env.CONNECTION_LOG, name);
      if (f === null) return text(404, "not found\n");
      return page(200, feedbackPage(setting.host, name, f, now()));
    },
  },
  {
    method: "POST",
    path: "/admin/feedback/{name}/state",
    changes: true,
    what: "marks one feedback: `state` (new, pending, wontfix, done), `issues`, `replied` (yes, or none); 303 to its page",
    answer: async ({ request, env, setting, name }) => {
      const back = `/admin/feedback/${name}`;
      const form = await formOf(request);
      if (form === null) return text(400, "bad request\n");
      const state = form.get("state");
      if (!(STATES as readonly string[]).includes(state ?? "")) return page(400, problemPage(setting.host, "沒有選狀態。", back));
      const issues = readIssues(form.get("issues") ?? "");
      if (issues === null) return page(400, problemPage(setting.host, "issue 編號只能是數字，用逗號或空白隔開。", back));
      if (issues.length > MOST_ISSUES) return page(400, problemPage(setting.host, `issue 編號最多 ${MOST_ISSUES} 個。`, back));
      const replied = form.get("replied");
      if (replied !== null && replied !== "yes") return text(400, "bad request\n");
      const marks: Marks = { state: state as State, issues, replied: replied === "yes" };
      if (!(await markFeedback(env.CONNECTION_LOG, name, marks))) return text(404, "not found\n");
      return seeOther(back);
    },
  },
  {
    method: "POST",
    path: "/admin/feedback/{name}/delete",
    changes: true,
    what: "deletes one feedback early, with its marks: `confirm` must be yes; 303 to the list",
    answer: async ({ request, env, setting, name }) => {
      const form = await formOf(request);
      if (form === null) return text(400, "bad request\n");
      if (form.get("confirm") !== "yes") return page(400, problemPage(setting.host, "要先勾選確定刪除。", `/admin/feedback/${name}`));
      if (!(await deleteFeedback(env.CONNECTION_LOG, name))) return text(404, "not found\n");
      return seeOther("/admin/");
    },
  },
];

/** The route of a method and a path, with the name in it, or null. */
function routeOf(method: string, pathname: string): { route: Route; name: string } | null {
  for (const route of ADMIN_ROUTES) {
    if (route.method !== method) continue;
    const [before, after] = route.path.split("{name}") as [string, string | undefined];
    if (after === undefined) {
      if (pathname === route.path) return { route, name: "" };
      continue;
    }
    if (!pathname.startsWith(before) || !pathname.endsWith(after)) continue;
    const name = pathname.slice(before.length, pathname.length - after.length);
    if (NAME.test(name)) return { route, name };
  }
  return null;
}

/**
 * Whether a request that changes something was sent by a page of this
 * domain: `Sec-Fetch-Site` is `same-origin` if the browser sent it, `Origin`
 * is the request's own origin, whose host is the admin's (`isAdminHost`), if
 * it sent that, and it sent at least one. Every browser the maintainers use
 * sends both with a form's POST.
 */
function fromThisSite(request: Request): boolean {
  const site = request.headers.get("Sec-Fetch-Site");
  const origin = request.headers.get("Origin");
  if (site === null && origin === null) return false;
  return (site === null || site === "same-origin") && (origin === null || origin === new URL(request.url).origin);
}

/** Answers a request to the admin's domain (`isAdminHost`), in the order above. */
export async function admin(request: Request, env: Env): Promise<Response> {
  const setting = adminSettingOf(env);
  const problem = adminSettingProblem(setting);
  if (problem !== null) {
    console.error(JSON.stringify({ event: "internal_error", page: "admin", where: "settings" }));
    return text(500, "internal error\n");
  }
  const s = setting as AdminSetting;
  let who;
  try {
    who = await identityOf(request, s);
  } catch (e) {
    console.error(JSON.stringify({ event: "internal_error", page: "admin", where: "access_keys", error: e instanceof Error ? e.name : "unknown" }));
    return text(500, "internal error\n");
  }
  if (who === null) return text(403, "forbidden\n");
  const url = new URL(request.url);
  const found = routeOf(request.method, url.pathname);
  if (found === null) return text(404, "not found\n");
  if (found.route.changes && !fromThisSite(request)) return text(403, "forbidden\n");
  try {
    return await found.route.answer({ request, url, env, setting: s, name: found.name });
  } catch (e) {
    console.error(JSON.stringify({ event: "internal_error", page: "admin", where: "route", error: e instanceof Error ? e.name : "unknown" }));
    return text(500, "internal error\n");
  }
}

/** What every other domain answers for an admin's path (`isAdminPath`). */
export const notOnThisDomain = (): Response => new Response("not found\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...EVERY_RESPONSE } });
