// The review pages (ADR-0043, "審核頁"; README.md, "審核頁"): where the
// maintainers disable accounts and review works, under /admin/ on the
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
import { accountsOf, type LegacyWork } from "../accounts.ts";
import { CHECK_ACCOUNTS } from "../../../worker/src/face-check.ts";
import { isDesigner, OFFICIAL } from "../../../worker/src/generated-id.ts";
import { isFaceCode } from "../../../worker/src/face-list.ts";
import { emailOf, formOf, linesOf } from "../forms.ts";
import { STUDIO_HEADERS, reviewListHeaders } from "../headers.ts";
import { type Came, listingStatus, listWork } from "../listing.ts";
import type { ListingStatus } from "../../../worker/src/studio-listing.ts";
import type { LegacyInbox, LegacyNotice } from "../notice.ts";
import { sendMail } from "../mail.ts";
import { previewOf } from "../picture.ts";
import { reportReviewCounts } from "../review-counts.ts";
import { PREVIEW_CSS } from "../style.ts";
import { threadsOf } from "../threads.ts";
import { workOf } from "../routes.ts";
import { type StudioSetting, isReviewSetting } from "../setting.ts";
import { type InReview, type PictureKind, REASON_MOST, type Work, allowedSubjects, mayApprove, readTopics } from "../work.ts";
import { identityOf } from "./access.ts";
import { DECISION_COPY, REVIEW_CSS } from "./decisions.ts";
import { REVIEW_SCRIPT } from "./review-assets.ts";
import { STUDIO_UTILITIES } from "../ui-utilities.ts";
import { REVIEW_PROBLEMS, type ReviewList, type ReviewProblem, designersPage, registrationsPage, reviewProblemPage, unreadListPage } from "./pages.ts";
import { REVIEW_ROUTES, type ReviewRoute, type ReviewRouteKey } from "./routes.ts";
import { RETURN_OPTIONS, type ReviewTyped, type ReviewWorkProblem, reviewWorkPage, reviewWorksPage } from "./work-pages.ts";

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
/** A review page; its frame is written asynchronously (worker/src/admin/frame.tsx, `layout`). */
const page = async (status: number, body: string | Promise<string>): Promise<Response> => answer(status, { "Content-Type": "text/html; charset=utf-8" }, await body);
const seeOther = (location: string): Response => answer(303, { Location: location }, null);

const isStudioDesigner = (value: string) => isDesigner(value) && value !== OFFICIAL;
const DESIGNERS = "/admin/designers";
const REGISTRATIONS = "/admin/registrations";
const WORKS = "/admin/works";
const reviewedPath = (state: "listed" | "returned", id: string): string => `${WORKS}?${state}=${id}`;

/** The largest form that returns a work, in bytes: several times what REASON_MOST characters take, so that a reason that is too long comes back on the page to be cut. */
const RETURN_FORM_BYTES = 64 * 1024;

/** The email a form of the review pages sent, in its one spelling, or null: no form, or no email in it. */
async function emailSent(request: Request): Promise<{ email: string; form: URLSearchParams } | null> {
  const form = await formOf(request);
  const email = form === null ? null : emailOf(form.get("email"));
  return form === null || email === null ? null : { email, form };
}

const problem = (setting: StudioSetting, status: number, what: ReviewProblem, back: ReviewList, href?: string): Promise<Response> => page(status, reviewProblemPage(setting, what, back, href));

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
      return seeOther(reviewedPath("listed", work));
    case "not_mailed":
      return problem(setting, 502, "list_not_mailed", WORKS, reviewedPath("listed", work));
    case "not_answered":
      return problem(setting, 502, "not_answered", WORKS, `${WORKS}?status=${work}#work-${work}`);
    // By another press of the button: what was asked for is done.
    case "already":
      return typed !== undefined ? seeOther(reviewedPath("listed", work)) : problem(setting, 409, "not_approved", WORKS);
    case "threads_missing":
      return problem(setting, 409, "threads_missing", WORKS);
    case "gone":
      return problem(setting, 409, "not_approved", WORKS);
    case "not_kept":
      return problem(setting, 409, "not_kept", WORKS);
    case "refused": {
      const [found] = await accountsOf(env).inReview(work);
      return found === undefined ? problem(setting, 409, "changed", WORKS) : page(409, reviewWorkPage(setting, found, { refused: came.why }, typed, await readTopics(env.BACK_END)));
    }
  }
}

/** A failed mail is a completed confirmation. An unavailable publication is not. */
async function decision(asked: Asked, back: typeof DESIGNERS | typeof REGISTRATIONS, success: string, status = 200, why?: ReviewProblem): Promise<Response> {
  if (asked.request.headers.get("Accept") !== "application/json") {
    return why ? problem(asked.setting, status, why, back) : seeOther(back);
  }
  const done = !why || why === "registration_not_mailed";
  const message = why ? REVIEW_PROBLEMS[why] : success;
  return answer(status, { "Content-Type": "application/json" }, JSON.stringify({ done, message }));
}

const decideThreadsConfirmation = (confirmed: boolean) => async (asked: Asked): Promise<Response> => {
  const { request, env, setting, ctx } = asked;
  const result = (status?: number, why?: ReviewProblem) =>
    decision(asked, REGISTRATIONS, confirmed ? DECISION_COPY.confirmed : DECISION_COPY.rejected, status, why);
  const form = await formOf(request);
  if (form === null) return text(400, "bad request\n");
  const designer = form.get("designer") ?? "";
  const threads = threadsOf(form.get("threads"));
  const code = form.get("code") ?? "";
  const rawTime = form.get("requested") ?? "";
  const requested = Number(rawTime);
  if (!isStudioDesigner(designer) || threads === null || !/^[A-HJ-NP-Z2-9]{6}$/.test(code) || !/^\d+$/.test(rawTime) || !Number.isSafeInteger(requested)) {
    return text(400, "bad request\n");
  }
  const account = await accountsOf(env).decideThreadsConfirmation({ designer, threads, code, requested }, confirmed);
  if (account === null) return result(409, "registration_changed");
  reportReviewCounts(env, ctx);
  if (account === "change_unavailable") return result(503, account);
  if (account === "no_proof") return result(409, "change_no_proof");
  if (confirmed && !(await sendMail(env, setting, account.email, { kind: "threads_confirmed" }))) {
    return result(502, "registration_not_mailed");
  }
  return result();
};

/** What each route of REVIEW_ROUTES (routes.ts) answers: one for each, and no other. */
const ANSWERS: { readonly [K in ReviewRouteKey]: (asked: Asked) => Promise<Response> } = {
  "GET /admin/": async () => seeOther(WORKS),
  "GET /admin/admin.css": async () => answer(200, { "Content-Type": "text/css; charset=utf-8" }, ADMIN_CSS + STUDIO_UTILITIES + PREVIEW_CSS + REVIEW_CSS),
  "GET /admin/review.js": async () => answer(200, { "Content-Type": "text/javascript; charset=utf-8" }, REVIEW_SCRIPT),
  "GET /admin/designers": async ({ request, env, setting }) => new Response(await designersPage(setting, await accountsOf(env).listed()), { headers: reviewListHeaders(new URL(request.url).origin, DESIGNERS) }),
  "POST /admin/designers/disable": async (asked) => {
    const { request, env, ctx } = asked;
    const result = (status?: number, why?: ReviewProblem) => decision(asked, DESIGNERS, DECISION_COPY.disabled, status, why);
    const sent = await emailSent(request);
    if (sent === null) return text(400, "bad request\n");
    if (sent.form.get("confirm") !== "yes") return result(400, "not_confirmed");
    const designer = sent.form.get("designer") ?? "";
    const threads = sent.form.get("threads");
    if (!isStudioDesigner(designer) || threads === null || (threads !== "" && threadsOf(threads) !== threads)) return text(400, "bad request\n");
    if (!(await accountsOf(env).disable({ email: sent.email, designer, threads: threads || null }, now().getTime()))) return result(409, "not_listed");
    reportReviewCounts(env, ctx);
    return result();
  },
  "GET /admin/registrations": async ({ request, env, setting }) => new Response(await registrationsPage(setting, await accountsOf(env).threadsConfirmationRequests(now().getTime())), { headers: reviewListHeaders(new URL(request.url).origin, REGISTRATIONS) }),
  "POST /admin/registrations/confirm": decideThreadsConfirmation(true),
  "POST /admin/registrations/reject": decideThreadsConfirmation(false),
  "GET /admin/works": async ({ env, setting, request }) => {
    const accounts = accountsOf(env);
    const query = new URL(request.url).searchParams;
    const state = query.has("listed") ? "listed" : "returned";
    const id = workOf(":work", query.get(state) ?? "");
    const [works, approved, outcome] = await Promise.all([
      accounts.inReview(),
      accounts.inReview(null, "approved"),
      id === null ? null : accounts.reviewOutcome(id, state),
    ]);
    const selected = state === "listed" && outcome ? id : approved.find(({ work }) => work.id === query.get("status"))?.work.id;
    const result = selected ? { id: selected, status: await listingStatus(env, selected, "review") } : undefined;
    return page(200, reviewWorksPage(setting, works, approved, outcome === null ? null : { ...outcome, state }, result));
  },
  "GET /admin/works/:work": ofWork(async ({ setting, env }, found) => page(200, reviewWorkPage(setting, found, null, undefined, await readTopics(env.BACK_END)))),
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
    const topics = await readTopics(env.BACK_END);
    const typed: ReviewTyped = { subjects: form.getAll("subject"), code, reason: "" };
    const refused = (why: ReviewWorkProblem): Promise<Response> => page(400, reviewWorkPage(setting, found, why, typed, topics));
    if (!mayApprove(found.work, topics)) return page(409, reviewWorkPage(setting, found, null, typed, topics));
    if (typed.subjects.length === 0) return refused("subjects");
    if (!allowedSubjects(typed.subjects, topics)) return page(409, reviewWorkPage(setting, found, { refused: "categories" }, typed, topics));
    if (code !== "" && !isFaceCode(code)) return refused("code");
    if (!(await accountsOf(env).approveWork(work, found.work.revision, { subjects: typed.subjects, code: code === "" ? null : code }))) return reviewConflict(asked);
    try {
      return await listed(asked, await listWork(env, setting, work), typed);
    } finally {
      reportReviewCounts(env, asked.ctx);
    }
  }, noSubmission),
  "POST /admin/works/:work/list": async (asked) => {
    const status = await listingStatus(asked.env, asked.work, "review");
    if (status.result !== "not_written") {
      const accounts = accountsOf(asked.env);
      const [approved] = await accounts.inReview(asked.work, "approved");
      if (!approved) return problem(asked.setting, 409, "not_approved", WORKS);
      if (status.result === "written") return page(409, reviewWorksPage(asked.setting, await accounts.inReview(), await accounts.inReview(null, "approved"), null, { id: asked.work, status }));
      return listed(asked, { came: "not_answered" });
    }
    const came = await listWork(asked.env, asked.setting, asked.work);
    if (came.came === "refused") reportReviewCounts(asked.env, asked.ctx);
    return listed(asked, came);
  },
  "POST /admin/works/:work/return": ofWork(async (asked, found) => {
    const { request, env, setting, work, ctx } = asked;
    const form = await formOf(request, RETURN_FORM_BYTES);
    if (form === null) return text(400, "bad request\n");
    if (!ofWhatIsThere(form, found)) return problem(setting, 409, "changed", WORKS);
    const typedReason = form.get("reason") ?? "";
    const reason = linesOf(typedReason, REASON_MOST);
    const selected = new Set(form.getAll("rule"));
    const rules = RETURN_OPTIONS.filter(({ id }) => selected.has(id)).map(({ id }) => id);
    if (rules.length !== selected.size || (reason === null && (rules.length === 0 || typedReason.trim() !== ""))) {
      return page(400, reviewWorkPage(setting, found, "reason", { subjects: found.work.subjects, code: "", reason: typedReason, rules }, await readTopics(env.BACK_END)));
    }
    const email = await accountsOf(env).returnWork(work, found.work.revision, reason, rules);
    if (email === null) return reviewConflict(asked);
    reportReviewCounts(env, ctx);
    // The work is returned whether the mail goes or not: its page says so.
    if (!(await sendMail(env, setting, email, { kind: "returned" }))) return problem(setting, 502, "return_not_mailed", WORKS, reviewedPath("returned", work));
    return seeOther(reviewedPath("returned", work));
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
    if (route.method === "GET" && (route.path === DESIGNERS || route.path === REGISTRATIONS)) {
      return page(503, unreadListPage(setting, route.path));
    }
    return text(500, "internal error\n");
  }
}

/** Only the local test build supplies these operations. No review route
 * accepts evidence, changes an approval or infers consent from an old one. */
interface LegacyAccounts {
  legacyWorks(): Promise<LegacyWork[]>;
  backToDraft(work: LegacyWork): Promise<boolean>;
  retireFulfilled(work: LegacyWork): Promise<void>;
}

export interface LegacyEvidence {
  /** The maintainer checked that no old sender can still deliver this write. */
  drained?: { id: string; revision: number }[];
  notices?: LegacyNotice[];
}

export async function reconcileLegacy(env: Env, accounts: LegacyAccounts, evidence: LegacyEvidence, active: ReadonlySet<string>, inbox: LegacyInbox) {
  const statuses = new Map<string, Extract<ListingStatus, { result: "written" }>>();
  for (const notice of evidence.notices ?? []) inbox.remember(notice);
  const works = [];
  const inventory = await accounts.legacyWorks();
  for (const work of inventory) {
    const { id, revision, state } = work;
    if (work.code && work.takedown_for) inbox.remember({ code: work.code, listedAt: work.takedown_for, version: null, receivedAt: null });
    if (active.has(id)) {
      works.push({ id, next: "processing", bucket: "check" as const });
      continue;
    }
    if (state === "approved" || state === "listed") {
      const status = await listingStatus(env, id, "review");
      if (status.result === "written") {
        const { first, current } = status;
        statuses.set(first.code, status);
        const kept = state === "listed" || await accountsOf(env).wasListed(id, first, Date.parse(first.at), revision);
        works.push(kept ? { id, next: current.state, bucket: "resolved" as const } : { id, next: "recheck", bucket: "check" as const });
        continue;
      }
      if (status.result !== "not_written" || state === "listed") {
        works.push({ id, next: status.result, bucket: "check" as const });
        continue;
      }
      if (!evidence.drained?.some(approval => approval.id === id && approval.revision === revision)) {
        works.push({ id, revision, next: "verify_drain", bucket: "check" as const });
        continue;
      }
    }
    const draft = state === "draft" || await accounts.backToDraft(work);
    works.push(draft ? { id, next: "draft", bucket: "resolved" as const } : { id, next: "recheck", bucket: "check" as const });
  }
  const notices = inbox.report(statuses, now().getTime());
  for (const work of inventory) {
    if (!work.code || !work.takedown_for || statuses.get(work.code)?.current.state !== "listed") continue;
    const matches = notices.filter(n => n.code === work.code && n.listedAt === work.takedown_for);
    if (matches.length && matches.every(n => n.bucket === "resolved")) await accounts.retireFulfilled(work);
  }
  const counts = { resolved: 0, check: 0, unfinished: 0 };
  for (const entry of [...works, ...notices]) counts[entry.bucket]++;
  return { works, notices, counts };
}
