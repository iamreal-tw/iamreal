// The review pages (ADR-0043, "審核頁"; README.md, "審核頁"): where the
// maintainers approve sign-ups, disable accounts and review works, under /admin/ on the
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
import { ADMIN_CSS } from "../../../worker/src/admin/style.ts";
import { accountsOf } from "../accounts.ts";
import { CHECK_ACCOUNTS } from "../../../worker/src/face-check.ts";
import { isFaceCode } from "../../../worker/src/face-list.ts";
import { emailOf, formOf, linesOf } from "../forms.ts";
import { STUDIO_HEADERS } from "../headers.ts";
import { type Came, listWork } from "../listing.ts";
import { sendMail } from "../mail.ts";
import { previewOf } from "../picture.ts";
import { reportReviewCounts } from "../review-counts.ts";
import { workOf } from "../routes.ts";
import { type StudioSetting, isReviewSetting } from "../setting.ts";
import { type InReview, type PictureKind, REASON_MOST, type Work, isSubject } from "../work.ts";
import { identityOf } from "./access.ts";
import { type ReviewList, type ReviewProblem, designersPage, reviewProblemPage, signupsPage } from "./pages.ts";
import { REVIEW_ROUTES, type ReviewRoute, type ReviewRouteKey } from "./routes.ts";
import { type ReviewTyped, type ReviewWorkProblem, reviewWorkPage, reviewWorksPage } from "./work-pages.ts";

/** Whether `pathname` is one of the review pages' own. */
export const isReviewPath = (pathname: string): boolean => pathname === "/admin" || pathname.startsWith("/admin/");

interface Asked {
  readonly ctx: Pick<ExecutionContext, "waitUntil">;
  readonly request: Request;
  readonly env: Env;
  readonly setting: StudioSetting;
  /** The ID of the work the path names; "" for a path that names none. */
  readonly work: string;
}

const answer = (status: number, headers: Record<string, string>, body: BodyInit | null): Response => new Response(body, { status, headers: { ...headers, ...STUDIO_HEADERS } });
const text = (status: number, body: string): Response => answer(status, { "Content-Type": "text/plain; charset=utf-8" }, body);
const page = (status: number, body: string): Response => answer(status, { "Content-Type": "text/html; charset=utf-8" }, body);
const seeOther = (location: string): Response => answer(303, { Location: location }, null);

const SIGNUPS = "/admin/";
const DESIGNERS = "/admin/designers";
const WORKS = "/admin/works";

/** The largest form that returns a work, in bytes: several times what REASON_MOST characters take, so that a reason that is too long comes back on the page to be cut. */
const RETURN_FORM_BYTES = 64 * 1024;

/** The email a form of the review pages sent, in its one spelling, or null: no form, or no email in it. */
async function emailSent(request: Request): Promise<{ email: string; form: URLSearchParams } | null> {
  const form = await formOf(request);
  const email = form === null ? null : emailOf(form.get("email"));
  return form === null || email === null ? null : { email, form };
}

const problem = (setting: StudioSetting, status: number, what: ReviewProblem, back: ReviewList): Response => page(status, reviewProblemPage(setting.host, what, back));

/** A route of one work: of one in review only. Review forms can explain why a work left the queue. */
const ofWork =
  (answers: (asked: Asked, found: InReview) => Promise<Response>, missing: (asked: Asked) => Response | Promise<Response> = ({ setting }) => problem(setting, 404, "not_in_review", WORKS)) =>
  async (asked: Asked): Promise<Response> => {
    const [found] = await accountsOf(asked.env).inReview(asked.work);
    return found === undefined ? missing(asked) : answers(asked, found);
  };

/** Whether the work was withdrawn, or something else made the review form stale. */
async function reviewConflict({ env, setting, work }: Asked, fallback: "not_in_review" | "changed" = "changed"): Promise<Response> {
  if (await accountsOf(env).wasWithdrawn(work)) return problem(setting, 409, "withdrawn", WORKS);
  return problem(setting, fallback === "changed" ? 409 : 404, fallback, WORKS);
}

const noSubmission = (asked: Asked): Promise<Response> => reviewConflict(asked, "not_in_review");

/** Whether a form was filled in on the page of the work as it is now. Looked at before anything else of the form: what is approved or returned is what the maintainer saw. */
const ofWhatIsThere = (form: URLSearchParams, { work }: InReview): boolean => form.get("revision") === String(work.revision);

/** One of the pictures kept of a work in review, made into the image that is answered. */
const pictureOf =
  (kind: PictureKind, made: (bytes: Uint8Array, work: Work) => Promise<Uint8Array> = async (bytes) => bytes) =>
  async ({ env, work: id }: Asked): Promise<Response> => {
    const kept = await accountsOf(env).pictureInReview(id, kind);
    return kept === null ? text(404, "not found\n") : answer(200, { "Content-Type": "image/png" }, (await made(kept.bytes, kept.work)) as Uint8Array<ArrayBuffer>);
  };
const preview = (account: string): ((asked: Asked) => Promise<Response>) => pictureOf("copy", (copy, work) => previewOf(copy, work, work.contrasts, account));

/** What is answered when the back end was asked to list a work (../listing.ts). Refused, the work is in review again, and its page says why, with what was `typed`. */
async function listed({ env, setting, work }: Pick<Asked, "env" | "setting" | "work">, came: Came, typed?: ReviewTyped): Promise<Response> {
  switch (came.came) {
    case "listed":
      return seeOther(WORKS);
    case "not_mailed":
      return problem(setting, 502, "list_not_mailed", WORKS);
    case "not_answered":
      return problem(setting, 502, "not_answered", WORKS);
    // By another press of the button: what was asked for is done.
    case "already":
      return typed !== undefined ? seeOther(WORKS) : problem(setting, 409, "not_approved", WORKS);
    case "gone":
      return problem(setting, 409, "not_approved", WORKS);
    case "not_kept":
      return problem(setting, 409, "not_kept", WORKS);
    case "refused": {
      const [found] = await accountsOf(env).inReview(work);
      return found === undefined ? problem(setting, 409, "changed", WORKS) : page(409, reviewWorkPage(setting.host, found, { refused: came.why }, typed));
    }
  }
}

/** What each route of REVIEW_ROUTES (routes.ts) answers: one for each, and no other. */
const ANSWERS: { readonly [K in ReviewRouteKey]: (asked: Asked) => Promise<Response> } = {
  "GET /admin/": async ({ env, setting }) => {
    const time = now().getTime();
    return page(200, signupsPage(setting.host, await accountsOf(env).listed(time), time));
  },
  "GET /admin/admin.css": async () => answer(200, { "Content-Type": "text/css; charset=utf-8" }, ADMIN_CSS),
  "GET /admin/designers": async ({ env, setting }) => page(200, designersPage(setting.host, await accountsOf(env).listed(now().getTime()))),
  "POST /admin/signups/approve": async ({ request, env, setting, ctx }) => {
    const sent = await emailSent(request);
    if (sent === null) return text(400, "bad request\n");
    if (!(await accountsOf(env).approve(sent.email, now().getTime()))) return problem(setting, 409, "not_pending", SIGNUPS);
    reportReviewCounts(env, ctx);
    // The account is approved whether the mail goes or not: the designer's own page says so at the next login.
    if (!(await sendMail(env, setting, sent.email, { kind: "approved" }))) return problem(setting, 502, "not_mailed", SIGNUPS);
    return seeOther(SIGNUPS);
  },
  "POST /admin/signups/reject": async ({ request, env, setting, ctx }) => {
    const sent = await emailSent(request);
    if (sent === null) return text(400, "bad request\n");
    if (!(await accountsOf(env).reject(sent.email))) return problem(setting, 409, "not_pending", SIGNUPS);
    reportReviewCounts(env, ctx);
    return seeOther(SIGNUPS);
  },
  "POST /admin/designers/disable": async ({ request, env, setting }) => {
    const sent = await emailSent(request);
    if (sent === null) return text(400, "bad request\n");
    if (sent.form.get("confirm") !== "yes") return problem(setting, 400, "not_confirmed", DESIGNERS);
    if (!(await accountsOf(env).disable(sent.email, now().getTime()))) return problem(setting, 409, "not_listed", DESIGNERS);
    return seeOther(DESIGNERS);
  },
  "GET /admin/works": async ({ env, setting }) => page(200, reviewWorksPage(setting.host, await accountsOf(env).inReview(), await accountsOf(env).inReview(null, "approved"))),
  "GET /admin/works/:work": ofWork(async ({ setting }, found) => page(200, reviewWorkPage(setting.host, found))),
  "GET /admin/works/:work/picture.png": pictureOf("whole"),
  "GET /admin/works/:work/short.png": preview(CHECK_ACCOUNTS[0]),
  "GET /admin/works/:work/long.png": preview(CHECK_ACCOUNTS[1]),
  "GET /admin/works/:work/thumbnail.png": pictureOf("thumbnail"),
  "POST /admin/works/:work/approve": ofWork(async (asked, found) => {
    const { request, env, setting, work } = asked;
    const form = await formOf(request);
    if (form === null) return text(400, "bad request\n");
    if (!ofWhatIsThere(form, found)) return problem(setting, 409, "changed", WORKS);
    const code = (form.get("code") ?? "").trim();
    const typed: ReviewTyped = { subjects: [...new Set(form.getAll("subject").filter(isSubject))], code, reason: "" };
    const refused = (why: ReviewWorkProblem): Response => page(400, reviewWorkPage(setting.host, found, why, typed));
    if (typed.subjects.length === 0) return refused("subjects");
    if (code !== "" && !isFaceCode(code)) return refused("code");
    if (!(await accountsOf(env).approveWork(work, found.work.revision, { subjects: typed.subjects, code: code === "" ? null : code }))) return reviewConflict(asked);
    try {
      return await listed(asked, await listWork(env, setting, work), typed);
    } finally {
      reportReviewCounts(env, asked.ctx);
    }
  }, noSubmission),
  "POST /admin/works/:work/list": async (asked) => {
    const came = await listWork(asked.env, asked.setting, asked.work);
    if (came.came === "refused") reportReviewCounts(asked.env, asked.ctx);
    return listed(asked, came);
  },
  "POST /admin/works/:work/return": ofWork(async (asked, found) => {
    const { request, env, setting, work, ctx } = asked;
    const form = await formOf(request, RETURN_FORM_BYTES);
    if (form === null) return text(400, "bad request\n");
    if (!ofWhatIsThere(form, found)) return problem(setting, 409, "changed", WORKS);
    const reason = linesOf(form.get("reason"), REASON_MOST);
    if (reason === null) return page(400, reviewWorkPage(setting.host, found, "reason", { subjects: found.work.subjects, code: "", reason: form.get("reason") ?? "" }));
    const email = await accountsOf(env).returnWork(work, found.work.revision, reason);
    if (email === null) return reviewConflict(asked);
    reportReviewCounts(env, ctx);
    // The work is returned whether the mail goes or not: its page says so.
    if (!(await sendMail(env, setting, email, { kind: "returned" }))) return problem(setting, 502, "return_not_mailed", WORKS);
    return seeOther(WORKS);
  }, noSubmission),
};

/** The route of a request, with the ID of the work its path names, "" where it names none; null if there is none. */
function routeOf(method: string, pathname: string): { readonly route: ReviewRoute; readonly work: string } | null {
  for (const route of REVIEW_ROUTES) {
    const work = route.method === method ? workOf(route.path, pathname) : null;
    if (work !== null) return { route, work };
  }
  return null;
}

/** Answers a request to a path of the review pages (`isReviewPath`), in the order above. `fromThisSite` is the studio's own check of where a request that changes something came from. */
export async function review(request: Request, env: Env, setting: StudioSetting, fromThisSite: (request: Request) => boolean, ctx: Pick<ExecutionContext, "waitUntil">): Promise<Response> {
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
  const found = routeOf(request.method, new URL(request.url).pathname);
  if (found === null) return text(404, "not found\n");
  const { route, work } = found;
  if (!(route.who as readonly string[]).includes(who.kind)) return text(403, "forbidden\n");
  if (route.changes && !fromThisSite(request)) return text(403, "forbidden\n");
  try {
    return await ANSWERS[`${route.method} ${route.path}` as ReviewRouteKey]({ request, env, setting, work, ctx });
  } catch (e) {
    console.error(JSON.stringify({ event: "internal_error", where: "review_route", error: e instanceof Error ? e.name : "unknown" }));
    return text(500, "internal error\n");
  }
}
