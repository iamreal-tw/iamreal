// The designers' studio (README.md): a Worker of its own, on a domain of its
// own (the setting `STUDIO`, setting.ts). Designers sign up and log in with
// an email and a code mailed to it. It has no binding to anything of the
// back end (wrangler.jsonc): it cannot read or write the proof log, the
// connection log or anything of a card proof, and it writes no connection
// log and sends no counts of its own.
//
// Every request is answered in this order, whatever its path:
//
//   1. The settings are in their form, or 500.
//   2. Its host is the studio's, or 404: the Worker answers on no other.
//   3. It is within the per-IP limit of the studio's requests (limits.ts), or
//      the page of too many requests, 429.
//   4. Its method and path are a route of STUDIO_ROUTES (routes.ts), or 404.
//   5. A route that changes something takes no request a browser says another
//      site sent, by `Sec-Fetch-Site` and `Origin`, and none that has
//      neither (`fromThisSite`), or 403: another site cannot sign anyone up,
//      log anyone in or out, or make the studio mail a code.
//   6. A route that asks for a code or tries one is within the per-IP limit
//      of those (limits.ts), or 429.
//   7. The route's answer.
//
// STUDIO_ROUTES is every path there is, and ANSWERS has an answer for each
// and no other; test/studio.test.ts goes through each of them.
import { now } from "#target";
import type { Signup } from "./account.ts";
import { SESSION_MS, accountsOf } from "./accounts.ts";
import { NO_SESSION_COOKIE, STUDIO_HEADERS, sessionCookie, sessionTokenOf } from "./headers.ts";
import { RETRY_AFTER_SECONDS, networkOfRequest, withinLimit } from "./limits.ts";
import { sendMail } from "./mail.ts";
import { LINK_MOST, NAME_MOST, accountPage, codePage, loginPage, signupPage, tooManyRequestsPage } from "./pages.ts";
import { type RouteKey, STUDIO_ROUTES, type StudioRoute } from "./routes.ts";
import { type CodeLimits, type StudioSetting, codeLimitsOf, isStudioSetting } from "./setting.ts";
import { STUDIO_CSS } from "./style.ts";

export { Accounts } from "./accounts.ts";

/** The largest form read, in bytes: three fields, the link the longest. */
const MAX_FORM_BYTES = 4096;

interface Asked {
  readonly request: Request;
  readonly env: Env;
  readonly setting: StudioSetting;
  readonly limits: CodeLimits;
}

const answer = (status: number, headers: Record<string, string>, body: BodyInit | null): Response => new Response(body, { status, headers: { ...headers, ...STUDIO_HEADERS } });
const text = (status: number, body: string): Response => answer(status, { "Content-Type": "text/plain; charset=utf-8" }, body);
const page = (status: number, body: string): Response => answer(status, { "Content-Type": "text/html; charset=utf-8" }, body);
const seeOther = (location: string, more: Record<string, string> = {}): Response => answer(303, { Location: location, ...more }, null);
const tooMany = (setting: StudioSetting): Response => answer(429, { "Content-Type": "text/html; charset=utf-8", "Retry-After": String(RETRY_AFTER_SECONDS) }, tooManyRequestsPage(setting));

/** The form a page sent, or null if it is too large or not a form. */
async function formOf(request: Request): Promise<URLSearchParams | null> {
  if (!(request.headers.get("Content-Type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return null;
  const declared = request.headers.get("Content-Length");
  if (declared !== null && !(Number(declared) <= MAX_FORM_BYTES)) return null;
  const body = await request.text();
  if (new TextEncoder().encode(body).length > MAX_FORM_BYTES) return null;
  return new URLSearchParams(body);
}

/** An email as the studio takes one: a name, an @ and a domain of two labels or more, 254 characters at most, nothing a header or a line of a mail could be broken with. */
const EMAIL = /^[a-z0-9._%+-]{1,64}@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** The one spelling of an email a form sent (trimmed, lowercase), or null if it is not one: an account, a code and a day's count are each the email's in this spelling. */
export function emailOf(typed: string | null): string | null {
  const email = (typed ?? "").trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}

/** A line a designer typed, trimmed, or null if it is empty, longer than `most` characters, or holds a control character or a line break. */
function lineOf(typed: string | null, most: number): string | null {
  const line = (typed ?? "").trim();
  return line !== "" && [...line].length <= most && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(line) ? line : null;
}

/**
 * Asks for a code for `email` and mails what came of it (accounts.ts,
 * `askCode`): the page that takes the code, or the form again (`again`) with
 * what went wrong. The same answer for an email with an account and for one
 * without.
 */
async function mailCode({ request, env, setting, limits }: Asked, email: string, signup: Signup | null, again: (problem: "limited" | "not_sent") => string): Promise<Response> {
  const accounts = accountsOf(env);
  const asked = await accounts.askCode(email, networkOfRequest(request), signup, now().getTime(), limits);
  if (asked.kind === "limited") return page(429, again("limited"));
  if (!(await sendMail(env, setting, email, asked))) {
    await accounts.dropCode(email);
    return page(503, again("not_sent"));
  }
  return page(200, codePage(setting, email));
}

/** What each route of STUDIO_ROUTES (routes.ts) answers: one for each, and no other. */
const ANSWERS: { readonly [K in RouteKey]: (asked: Asked) => Promise<Response> } = {
  "GET /": async ({ request, env, setting }) => {
    const token = sessionTokenOf(request);
    const account = token === null ? null : await accountsOf(env).accountOf(token, now().getTime());
    return account === null ? seeOther("/login") : page(200, accountPage(setting, account));
  },
  "GET /signup": async ({ setting }) => page(200, signupPage(setting)),
  "POST /signup": async (asked) => {
    const { request, setting } = asked;
    const form = await formOf(request);
    if (form === null) return text(400, "bad request\n");
    const typed = { email: form.get("email") ?? "", name: form.get("name") ?? "", link: form.get("link") ?? "" };
    const email = emailOf(typed.email);
    if (email === null) return page(400, signupPage(setting, typed, "email"));
    const name = lineOf(typed.name, NAME_MOST);
    if (name === null) return page(400, signupPage(setting, typed, "name"));
    const link = lineOf(typed.link, LINK_MOST);
    if (link === null) return page(400, signupPage(setting, typed, "link"));
    return mailCode(asked, email, { name, link }, (problem) => signupPage(setting, typed, problem));
  },
  "GET /login": async ({ setting }) => page(200, loginPage(setting)),
  "POST /login": async (asked) => {
    const { request, setting } = asked;
    const form = await formOf(request);
    if (form === null) return text(400, "bad request\n");
    const typed = form.get("email") ?? "";
    const email = emailOf(typed);
    if (email === null) return page(400, loginPage(setting, typed, "email"));
    return mailCode(asked, email, null, (problem) => loginPage(setting, typed, problem));
  },
  "POST /login/code": async ({ request, env, setting }) => {
    const form = await formOf(request);
    if (form === null) return text(400, "bad request\n");
    const email = emailOf(form.get("email"));
    if (email === null) return text(400, "bad request\n");
    const code = (form.get("code") ?? "").trim();
    // A code that is not six digits is no try: it is refused here, and the email's code keeps its tries.
    const token = /^[0-9]{6}$/.test(code) ? await accountsOf(env).tryCode(email, code, now().getTime()) : null;
    if (token === null) return page(400, codePage(setting, email, "code"));
    return seeOther("/", { "Set-Cookie": sessionCookie(token, SESSION_MS / 1000) });
  },
  "POST /logout": async ({ request, env }) => {
    const token = sessionTokenOf(request);
    if (token !== null) await accountsOf(env).logout(token);
    return seeOther("/login", { "Set-Cookie": NO_SESSION_COOKIE });
  },
  "GET /studio.css": async () => answer(200, { "Content-Type": "text/css; charset=utf-8" }, STUDIO_CSS),
};

const routeOf = (method: string, pathname: string): StudioRoute | null => STUDIO_ROUTES.find((r) => r.method === method && r.path === pathname) ?? null;

/**
 * Whether a request that changes something may: a browser says it is the
 * studio's own page that sent it. `Sec-Fetch-Site` is `same-origin` if it is
 * there, `Origin` is the request's own origin if it is there, and at least
 * one of the two is there: every browser sends both with a form's POST. A
 * login is by a cookie the browser sends with a form another site makes it
 * send too (`SameSite=Lax` keeps it off such a POST, and this holds without
 * it); and the forms before the login must not be another site's to send
 * either, or it could log a designer in to an account of its own.
 */
function fromThisSite(request: Request): boolean {
  const site = request.headers.get("Sec-Fetch-Site");
  const origin = request.headers.get("Origin");
  if (site === null && origin === null) return false;
  return (site === null || site === "same-origin") && (origin === null || origin === new URL(request.url).origin);
}

export default {
  async fetch(request, env): Promise<Response> {
    const setting: unknown = (env as { STUDIO?: unknown }).STUDIO;
    const limits = codeLimitsOf(env as unknown as Record<string, unknown>);
    if (!isStudioSetting(setting) || limits === null) {
      console.error(JSON.stringify({ event: "internal_error", where: "settings" }));
      return text(500, "internal error\n");
    }
    const url = new URL(request.url);
    if (url.hostname !== setting.host) return text(404, "not found\n");
    if (!(await withinLimit(env, "studio", request))) return tooMany(setting);
    const route = routeOf(request.method, url.pathname);
    if (route === null) return text(404, "not found\n");
    if (route.changes && !fromThisSite(request)) return text(403, "forbidden\n");
    if (route.code && !(await withinLimit(env, "codes", request))) return tooMany(setting);
    try {
      return await ANSWERS[`${route.method} ${route.path}` as RouteKey]({ request, env, setting, limits });
    } catch (e) {
      console.error(JSON.stringify({ event: "internal_error", where: "route", error: e instanceof Error ? e.name : "unknown" }));
      return text(500, "internal error\n");
    }
  },
} satisfies ExportedHandler<Env>;
