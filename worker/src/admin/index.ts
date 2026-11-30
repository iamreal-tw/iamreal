// The admin (ADR-0041, "管理後台"; README.md, "管理後台"): the maintainers'
// pages, and the same routes as JSON for the AI on a maintainer's computer
// (README.md, "AI 用 service token 進來"), on a domain of their own (the
// setting `ADMIN`, setting.ts) with Cloudflare Access in front. The Worker
// hands a request to this module when its host is that domain, before it
// looks at the path (src/index.ts); on that domain there is nothing but this.
// On every other domain a path under /admin/ is 404 (`isAdminPath`).
//
// Every request is answered in this order, whatever its path:
//
//   1. The setting is in its form, or 500.
//   2. Its Access JWT is a maintainer's or the AI's (access.ts), or 403.
//   3. Its method and path are a route of ADMIN_ROUTES (routes.ts), or 404.
//   4. The route is one the JWT's kind may ask (its `who`), or 403.
//   5. A route that changes something takes no request a browser says another
//      site sent, by `Sec-Fetch-Site` and `Origin`, and a maintainer's only
//      if it has one of them (`fromThisSite`), or 403: another site cannot
//      press a button for a maintainer who is logged in.
//   6. The route's answer: a page to a maintainer, JSON to the AI.
//
// ADMIN_ROUTES is every path there is, and ANSWERS has an answer for each
// and no other; test/admin.test.ts goes through each of them, and fails when
// one is added that it does not list. Nothing
// here writes the connection log or counts anything, and no per-IP limit is
// counted: Access is in front, and the requests are the maintainers' and
// the AI's.
import { now } from "#target";
import { REASON_MOST, type Turn, cardProofsSwitchOf, isReason } from "../card-proofs-switch.ts";
import { SCREENSHOTS_MOST } from "../feedback-limits.ts";
import { EVERY_RESPONSE, ADMIN_HEADERS } from "../headers.ts";
import { type Identity, identityOf } from "./access.ts";
import { ISSUE, MOST_ISSUES, type Marks, NAME, deleteFeedback, isState, listFeedback, markFeedback, openingOf, readFeedbackOf, readScreenshot, receivedOf } from "./feedback-store.ts";
import { DEFAULT_FILTER, FILTERS, cardProofsPage, deletion, feedbackPage, listPage, problemPage } from "./pages.ts";
import { ADMIN_ROUTES, type AdminRoute, type RouteKey } from "./routes.ts";
import { type AdminSetting, isAdminSetting } from "./setting.ts";
import { ADMIN_CSS } from "./style.ts";

/** The setting as it is, or undefined for none (absent, or null). */
const adminSettingOf = (env: Env): unknown => (env as { ADMIN?: unknown }).ADMIN ?? undefined;

/**
 * Whether a request to `hostname` is for the admin: the setting names that
 * host. Read before the setting's form is checked, so that a setting that
 * is wrong takes down the admin only, never the site.
 */
export function isAdminHost(env: Env, hostname: string): boolean {
  const setting = adminSettingOf(env);
  return typeof setting === "object" && setting !== null && (setting as { host?: unknown }).host === hostname;
}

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
  /** Who asked: a maintainer is answered pages, the AI JSON. */
  readonly who: Identity;
  /** The feedback's name, for a route with `{name}`. */
  readonly name: string;
  /** The screenshot's number, 1 to SCREENSHOTS_MOST, for a route with `{n}`. */
  readonly n: number;
}

const answer = (status: number, headers: Record<string, string>, body: BodyInit | null): Response => new Response(body, { status, headers: { ...headers, ...ADMIN_HEADERS, ...EVERY_RESPONSE } });
const text = (status: number, body: string): Response => answer(status, { "Content-Type": "text/plain; charset=utf-8" }, body);
const page = (status: number, body: string): Response => answer(status, { "Content-Type": "text/html; charset=utf-8" }, body);
const seeOther = (location: string): Response => answer(303, { Location: location }, null);
const json = (status: number, body: unknown): Response => answer(status, { "Content-Type": "application/json; charset=utf-8" }, `${JSON.stringify(body)}\n`);

/** A feedback's marks and when it is deleted, the feedback received at `received`, as the AI reads them (`json`). */
const marksAndDeletion = (received: string, marks: Marks, at: Date): Record<string, unknown> => {
  const d = deletion(received, at);
  return { state: marks.state, issues: marks.issues, replied: marks.replied, deleted_on: d.day, days_left: d.daysLeft };
};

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

/**
 * Turns the admin's switch that stops taking card proofs (card-proofs-switch.ts),
 * with the reason the form sent, which goes in the public file as it is.
 */
async function turnSwitch({ request, env, setting }: Asked, turn: Turn): Promise<Response> {
  const back = "/admin/card-proofs";
  const form = await formOf(request);
  if (form === null) return text(400, "bad request\n");
  const reason = form.get("reason") ?? "";
  if (!isReason(reason)) return page(400, problemPage(setting.host, reason.trim() === "" ? "要寫理由。" : `理由最多 ${REASON_MOST} 字。`, back));
  const turned = await cardProofsSwitchOf(env).turn(turn, reason);
  if (turned === "not_written") return page(503, problemPage(setting.host, "公開檔寫不進去，開關沒有改。請再試一次。", back));
  if (turned === "unchanged") return page(409, problemPage(setting.host, turn === "pause" ? "管理後台的開關已經是停止。" : "管理後台的開關已經是照常收過卡。", back));
  return seeOther(back);
}

/** What each route of ADMIN_ROUTES (routes.ts) answers: one for each, and no other. */
const ANSWERS: { readonly [K in RouteKey]: (asked: Asked) => Promise<Response> } = {
  "GET /": async () => seeOther("/admin/"),
  "GET /admin/": async ({ url, env, setting, who }) => {
    const show = url.searchParams.get("show") ?? DEFAULT_FILTER.show;
    const filter = FILTERS.find((f) => f.show === show);
    if (filter === undefined) return text(404, "not found\n");
    const after = url.searchParams.get("after");
    if (after !== null && !NAME.test(after)) return text(404, "not found\n");
    const shown = (await listFeedback(env.CONNECTION_LOG)).filter((l) => filter.states.includes(l.marks.state));
    const rest = after === null ? shown : shown.filter((l) => l.name > after);
    const onPage = rest.slice(0, LIST_PAGE);
    const next = rest.length > LIST_PAGE ? `/admin/?${new URLSearchParams({ ...(filter !== DEFAULT_FILTER && { show }), after: onPage[onPage.length - 1]!.name })}` : null;
    // The AI is not given any feedback's text in the list: it reads one feedback at a time (ADR-0041, "交給 AI、回信、開票").
    if (who.kind === "ai") return json(200, { show: filter.show, count: shown.length, feedback: onPage.map((l) => ({ name: l.name, received: receivedOf(l.name), ...marksAndDeletion(receivedOf(l.name), l.marks, now()) })), next });
    const items = await Promise.all(onPage.map(async (l) => ({ ...l, opening: await openingOf(env.CONNECTION_LOG, l.name, OPENING_CHARS) })));
    return page(200, listPage(setting.host, filter, shown.length, items, next, now()));
  },
  "GET /admin/admin.css": async () => answer(200, { "Content-Type": "text/css; charset=utf-8" }, ADMIN_CSS),
  "GET /admin/feedback/{name}": async ({ env, setting, who, name }) => {
    const f = await readFeedbackOf(env.CONNECTION_LOG, name);
    if (f === null) return text(404, "not found\n");
    if (who.kind === "ai") {
      const screenshots = f.screenshots.map((s) => ({ type: s.type, path: `/admin/feedback/${name}/screenshots/${s.n}` }));
      return json(200, { name, received: f.received, message: f.message, email: f.email, device: f.device, ...marksAndDeletion(f.received, f.marks, now()), screenshots });
    }
    return page(200, feedbackPage(setting.host, name, f, now()));
  },
  "GET /admin/feedback/{name}/screenshots/{n}": async ({ env, name, n }) => {
    const shot = await readScreenshot(env.CONNECTION_LOG, name, n);
    if (shot === null) return text(404, "not found\n");
    // The type is one of the two it was taken as, never the object's own; with nosniff (EVERY_RESPONSE) a browser takes it as nothing else.
    return answer(200, { "Content-Type": shot.type }, shot.body);
  },
  "POST /admin/feedback/{name}/state": async ({ request, env, setting, who, name }) => {
    const back = `/admin/feedback/${name}`;
    // What is wrong, to the AI as the field it is in, to a maintainer as a page that says it.
    const wrong = (field: string, problem: string | null): Response => (who.kind === "ai" ? json(400, { error: field }) : problem === null ? text(400, "bad request\n") : page(400, problemPage(setting.host, problem, back)));
    const form = await formOf(request);
    if (form === null) return wrong("form", null);
    const state = form.get("state");
    if (!isState(state)) return wrong("state", "沒有選狀態。");
    const issues = readIssues(form.get("issues") ?? "");
    if (issues === null) return wrong("issues", "issue 編號只能是數字，用逗號或空白隔開。");
    if (issues.length > MOST_ISSUES) return wrong("issues", `issue 編號最多 ${MOST_ISSUES} 個。`);
    const replied = form.get("replied");
    if (replied !== null && replied !== "yes") return wrong("replied", null);
    const marks: Marks = { state, issues, replied: replied === "yes" };
    if (!(await markFeedback(env.CONNECTION_LOG, name, marks))) return text(404, "not found\n");
    return who.kind === "ai" ? json(200, { name, ...marks }) : seeOther(back);
  },
  "POST /admin/feedback/{name}/delete": async ({ request, env, setting, name }) => {
    const form = await formOf(request);
    if (form === null) return text(400, "bad request\n");
    if (form.get("confirm") !== "yes") return page(400, problemPage(setting.host, "要先勾選確定刪除。", `/admin/feedback/${name}`));
    if (!(await deleteFeedback(env.CONNECTION_LOG, name))) return text(404, "not found\n");
    return seeOther("/admin/");
  },
  "GET /admin/card-proofs": async ({ env, setting }) => {
    // The setting as it is, not checked: the page says what the API does with a value it does not take.
    const paused = (env as { CARD_PROOFS_PAUSED?: unknown }).CARD_PROOFS_PAUSED;
    const adminPaused = await cardProofsSwitchOf(env).paused();
    return page(200, cardProofsPage(setting.host, { adminPaused, setting: paused === undefined ? undefined : String(paused) }));
  },
  "POST /admin/card-proofs/pause": (asked) => turnSwitch(asked, "pause"),
  "POST /admin/card-proofs/resume": (asked) => turnSwitch(asked, "resume"),
};

/** What a part of a route's path in braces may be: a feedback's name (NAME), a screenshot's number. */
const PLACEHOLDERS: ReadonlyMap<string, (part: string) => boolean> = new Map([
  ["{name}", (p: string) => NAME.test(p)],
  ["{n}", (p: string) => /^[1-9]$/.test(p) && Number(p) <= SCREENSHOTS_MOST],
]);

/** The route of a method and a path, with the name and the number in it, or null: the path's parts between slashes are the route's, one by one, or what a placeholder may be. */
function routeOf(method: string, pathname: string): { route: AdminRoute; name: string; n: number } | null {
  const parts = pathname.split("/");
  for (const route of ADMIN_ROUTES) {
    if (route.method !== method) continue;
    const want = route.path.split("/");
    if (want.length !== parts.length) continue;
    const found: Record<string, string> = {};
    let matches = true;
    for (const [i, w] of want.entries()) {
      const part = parts[i]!;
      const placeholder = PLACEHOLDERS.get(w);
      if (placeholder === undefined ? w !== part : !placeholder(part)) matches = false;
      else if (placeholder !== undefined) found[w] = part;
    }
    if (matches) return { route, name: found["{name}"] ?? "", n: Number(found["{n}"] ?? 0) };
  }
  return null;
}

/**
 * Whether a request that changes something may: no browser says another
 * site sent it, `Sec-Fetch-Site` `same-origin` if it is there, `Origin` the
 * request's own origin, whose host is the admin's (`isAdminHost`), if it is
 * there.
 *
 * A maintainer's request must also have at least one of the two: it is by
 * the cookie Access set in the maintainer's browser, which the browser sends
 * with a form another site makes it send as well, and every browser the
 * maintainers use sends both with a form's POST. The AI's may have neither,
 * as a request of a command line does not (README.md, "AI 用 service token
 * 進來"): it is by the two headers of the service token, which the AI puts
 * in each request itself and which no other site can make a browser send
 * without the token's secret. Access sets a cookie for the AI's JWT too; used
 * as the README says, it is in no browser, and if it were, the browser would
 * say where a form came from, as above.
 */
function fromThisSite(request: Request, who: Identity): boolean {
  const site = request.headers.get("Sec-Fetch-Site");
  const origin = request.headers.get("Origin");
  if (site === null && origin === null) return who.kind === "ai";
  return (site === null || site === "same-origin") && (origin === null || origin === new URL(request.url).origin);
}

/** Answers a request to the admin's domain (`isAdminHost`), in the order above. */
export async function admin(request: Request, env: Env): Promise<Response> {
  const setting = adminSettingOf(env);
  if (!isAdminSetting(setting)) {
    console.error(JSON.stringify({ event: "internal_error", page: "admin", where: "settings" }));
    return text(500, "internal error\n");
  }
  let who;
  try {
    who = await identityOf(request, setting);
  } catch (e) {
    console.error(JSON.stringify({ event: "internal_error", page: "admin", where: "access_keys", error: e instanceof Error ? e.name : "unknown" }));
    return text(500, "internal error\n");
  }
  if (who === null) return text(403, "forbidden\n");
  const url = new URL(request.url);
  const found = routeOf(request.method, url.pathname);
  if (found === null) return text(404, "not found\n");
  if (!found.route.who.includes(who.kind)) return text(403, "forbidden\n");
  if (found.route.changes && !fromThisSite(request, who)) return text(403, "forbidden\n");
  try {
    return await ANSWERS[`${found.route.method} ${found.route.path}` as RouteKey]({ request, url, env, setting, who, name: found.name, n: found.n });
  } catch (e) {
    console.error(JSON.stringify({ event: "internal_error", page: "admin", where: "route", error: e instanceof Error ? e.name : "unknown" }));
    return text(500, "internal error\n");
  }
}

/** What every other domain answers for an admin's path (`isAdminPath`). */
export const notOnThisDomain = (): Response => new Response("not found\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...EVERY_RESPONSE } });
