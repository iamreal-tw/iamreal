// The review pages (ADR-0043, "審核頁"; README.md, "審核頁"): where the
// maintainers approve sign-ups and disable accounts, under /admin/ on the
// studio's own domain, with Cloudflare Access in front. The way is the back
// end's admin's (ADR-0041). The Worker hands a request to this module when
// its path is under /admin/ (../index.ts), after its host was checked.
//
// Every such request is answered in this order, whatever its path:
//
//   1. The environment has the setting `REVIEW`, or 404: without it there
//      are no review pages. In another form than its own, 500.
//   2. Its Access JWT is a maintainer's or a service token's
//      (access.ts), or 403.
//   3. Its method and path are a route of REVIEW_ROUTES (routes.ts), or 404.
//   4. The route is one the JWT's kind may ask (its `who`), or 403: a
//      service token's may ask none.
//   5. A route that changes something takes no request a browser says
//      another site sent, and none without `Sec-Fetch-Site` and `Origin`
//      both (../index.ts, `fromThisSite`), or 403: another site cannot press
//      a button for a maintainer who is logged in.
//   6. The route's answer.
//
// REVIEW_ROUTES is every path there is, and ANSWERS has an answer for each
// and no other; test/review.test.ts goes through each of them. No per-IP
// limit is counted here: Access is in front, and the requests are the
// maintainers'.
import { now } from "#target";
import { accountsOf } from "../accounts.ts";
import { emailOf, formOf } from "../forms.ts";
import { STUDIO_HEADERS } from "../headers.ts";
import { sendMail } from "../mail.ts";
import { type StudioSetting, isReviewSetting } from "../setting.ts";
import { identityOf } from "./access.ts";
import { type ReviewProblem, designersPage, reviewProblemPage, signupsPage } from "./pages.ts";
import { REVIEW_ROUTES, type ReviewRoute, type ReviewRouteKey } from "./routes.ts";

/** Whether `pathname` is one of the review pages' own. */
export const isReviewPath = (pathname: string): boolean => pathname === "/admin" || pathname.startsWith("/admin/");

interface Asked {
  readonly request: Request;
  readonly env: Env;
  readonly setting: StudioSetting;
}

const answer = (status: number, headers: Record<string, string>, body: BodyInit | null): Response => new Response(body, { status, headers: { ...headers, ...STUDIO_HEADERS } });
const text = (status: number, body: string): Response => answer(status, { "Content-Type": "text/plain; charset=utf-8" }, body);
const page = (status: number, body: string): Response => answer(status, { "Content-Type": "text/html; charset=utf-8" }, body);
const seeOther = (location: string): Response => answer(303, { Location: location }, null);

const SIGNUPS = "/admin/";
const DESIGNERS = "/admin/designers";

/** The email a form of the review pages sent, in its one spelling, or null: no form, or no email in it. */
async function emailSent(request: Request): Promise<{ email: string; form: URLSearchParams } | null> {
  const form = await formOf(request);
  const email = form === null ? null : emailOf(form.get("email"));
  return form === null || email === null ? null : { email, form };
}

const problem = (setting: StudioSetting, status: number, what: ReviewProblem, back: typeof SIGNUPS | typeof DESIGNERS): Response => page(status, reviewProblemPage(setting.host, what, back));

/** What each route of REVIEW_ROUTES (routes.ts) answers: one for each, and no other. */
const ANSWERS: { readonly [K in ReviewRouteKey]: (asked: Asked) => Promise<Response> } = {
  "GET /admin/": async ({ env, setting }) => {
    const time = now().getTime();
    return page(200, signupsPage(setting.host, await accountsOf(env).listed(time), time));
  },
  "GET /admin/designers": async ({ env, setting }) => page(200, designersPage(setting.host, await accountsOf(env).listed(now().getTime()))),
  "POST /admin/signups/approve": async ({ request, env, setting }) => {
    const sent = await emailSent(request);
    if (sent === null) return text(400, "bad request\n");
    if (!(await accountsOf(env).approve(sent.email, now().getTime()))) return problem(setting, 409, "not_pending", SIGNUPS);
    // The account is approved whether the mail goes or not: the designer's own page says so at the next login.
    if (!(await sendMail(env, setting, sent.email, { kind: "approved" }))) return problem(setting, 502, "not_mailed", SIGNUPS);
    return seeOther(SIGNUPS);
  },
  "POST /admin/signups/reject": async ({ request, env, setting }) => {
    const sent = await emailSent(request);
    if (sent === null) return text(400, "bad request\n");
    if (!(await accountsOf(env).reject(sent.email))) return problem(setting, 409, "not_pending", SIGNUPS);
    return seeOther(SIGNUPS);
  },
  "POST /admin/designers/disable": async ({ request, env, setting }) => {
    const sent = await emailSent(request);
    if (sent === null) return text(400, "bad request\n");
    if (sent.form.get("confirm") !== "yes") return problem(setting, 400, "not_confirmed", DESIGNERS);
    if (!(await accountsOf(env).disable(sent.email, now().getTime()))) return problem(setting, 409, "not_listed", DESIGNERS);
    return seeOther(DESIGNERS);
  },
};

const routeOf = (method: string, pathname: string): ReviewRoute | null => REVIEW_ROUTES.find((r) => r.method === method && r.path === pathname) ?? null;

/** Answers a request to a path of the review pages (`isReviewPath`), in the order above. `fromThisSite` is the studio's own check of where a request that changes something came from. */
export async function review(request: Request, env: Env, setting: StudioSetting, fromThisSite: (request: Request) => boolean): Promise<Response> {
  const app: unknown = (env as { REVIEW?: unknown }).REVIEW;
  if (app === undefined) return text(404, "not found\n");
  if (!isReviewSetting(app)) {
    console.error(JSON.stringify({ event: "internal_error", where: "review_settings" }));
    return text(500, "internal error\n");
  }
  let who;
  try {
    who = await identityOf(request, app);
  } catch (e) {
    console.error(JSON.stringify({ event: "internal_error", where: "review_access_keys", error: e instanceof Error ? e.name : "unknown" }));
    return text(500, "internal error\n");
  }
  if (who === null) return text(403, "forbidden\n");
  const route = routeOf(request.method, new URL(request.url).pathname);
  if (route === null) return text(404, "not found\n");
  if (!(route.who as readonly string[]).includes(who.kind)) return text(403, "forbidden\n");
  if (route.changes && !fromThisSite(request)) return text(403, "forbidden\n");
  try {
    return await ANSWERS[`${route.method} ${route.path}` as ReviewRouteKey]({ request, env, setting });
  } catch (e) {
    console.error(JSON.stringify({ event: "internal_error", where: "review_route", error: e instanceof Error ? e.name : "unknown" }));
    return text(500, "internal error\n");
  }
}
