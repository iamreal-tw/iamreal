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
//      A path under /admin/ is the review pages', which go on from here by
//      their own order (review/index.ts): Access's JWT, their own routes.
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
//
// Every hour the schedule (wrangler.jsonc, "triggers") sends the maintainers
// a mail about new works to review, if there are any
// (notice.ts).
import { now } from "#target";
import { isShade, readShade } from "../../worker/src/face-shade.ts";
import { CHECK_ACCOUNTS } from "../../worker/src/face-check.ts";
import { offeringOperation, topicOperation, type TopicResult } from "../../worker/src/studio-listing.ts";
import type { AskedByStudio, DesignerOrder, FaceProof, ListingStatus, OfferingStatus, OrderResult } from "../../worker/src/studio-listing.ts";
import { SESSION_MS, accountsOf } from "./accounts.ts";
import { FACE_MOST_BYTES, NAME_MOST as WORK_NAME_MOST, isFaceCode, isWords, validCrop } from "../../worker/src/face-list.ts";
import { hasConfirmedThreads, type Account, type Signup } from "./account.ts";
import { accountSettingsPage, deleteAccountPage, emailChangeCodePage, emailChangePage } from "./account-pages.ts";
import { emailOf, formOf, hasSeriesField, lineOf, pictureUploadOf, type PictureUpload } from "./forms.ts";
import { deskNavigation } from "./desk.tsx";
import { DESK_SCRIPT } from "./desk-script.ts";
import { ASSURANCE, GUIDELINES_CONTENT, GUIDELINES_TITLE, LOW_CONTRAST } from "./guidelines.ts";
import { bundledArtwork, lilyExample } from "./guidelines-picture.ts";
import { COPY_HEADERS, EDITOR_HEADERS, GUIDELINES_HEADERS, NO_SESSION_COOKIE, PICTURE_FORM_HEADERS, STUDIO_HEADERS, TRIAL_HEADERS, sessionCookie, sessionTokenOf } from "./headers.ts";
import { trialPage } from "./trial.tsx";
import { topicsPage } from "./listed-topics.ts";
import { TRIAL_CSS } from "./trial-style.ts";
import { TRIAL_SCRIPT } from "./trial-script.ts";
import { EDITOR_SCRIPT } from "./editor-script.ts";
import { RETRY_AFTER_SECONDS, networkOfRequest, withinLimit } from "./limits.ts";
import { type PublicationResult, listingStatus, publishWork } from "./listing.ts";
import { sendMail } from "./mail.ts";
import { changeThreadsPage, codePage, completeThreadsPage, contactNoticePage, loginPage, registrationPage, signupPage, threadsChangeMailProblemPage, tooManyRequestsPage, page as renderPage } from "./pages.ts";
import { confirmThreads, threadsOf } from "./threads.ts";
import { noticeNew } from "./notice.ts";
import { reportReviewCounts } from "./review-counts.ts";
import { isReviewPath, review } from "./review/index.ts";
import { measureKept, previewOf, takePicture } from "./picture.ts";
import { type RouteKey, routeOf } from "./routes.ts";
import { type CodeLimits, type StudioSetting, codeLimitsOf, isReviewSetting, isStudioSetting } from "./setting.ts";
import { STUDIO_CSS } from "./style.ts";
import { STUDIO_UTILITIES } from "./ui-utilities.ts";
import { type DraftUploadResult, isUploadOperation, Uploads } from "./uploads.ts";
import { publicationTerms, TERMS_SHA256 } from "./terms.ts";
import { type PictureKind, type Topics, type Work, type WorkFields, allowedSubjects, completeAppearances, firstAppearance, isAppearance, listedTopics, mayChange, readTopics, wordsForAppearance } from "./work.ts";
import { WORK_PROBLEMS, type WallStatus, type WorkProblem, hasNewPictureForm, savedPicture, savedSettings, publicationPage, wallAddress, wallQuery, workPage } from "./work-pages.ts";
import { deskPage } from "./works-wall.tsx";
import { type Move, type OrderItem, type OrderNote, arrangeAddress, moved, orderPage, orderReturnAddress } from "./order-page.tsx";
import { submitPage } from "./submit-page.tsx";

export { Accounts } from "./accounts.ts";

interface Asked {
  readonly key: RouteKey;
  readonly ctx: Pick<ExecutionContext, "waitUntil">;
  readonly request: Request;
  readonly env: Env;
  readonly setting: StudioSetting;
  readonly limits: CodeLimits;
  /** The ID of the work the path names; "" for a path that names none. */
  readonly work: string;
}

const answer = (status: number, headers: Record<string, string>, body: BodyInit | null): Response => new Response(body, { status, headers: { ...STUDIO_HEADERS, ...headers } });
const text = (status: number, body: string): Response => answer(status, { "Content-Type": "text/plain; charset=utf-8" }, body);
/** A page: at once for one already written, later for one React is writing (account-forms.tsx). */
function page(status: number, body: string): Response;
function page(status: number, body: Promise<string>): Promise<Response>;
function page(status: number, body: string | Promise<string>): Response | Promise<Response> {
  const html = (text: string) => answer(status, { "Content-Type": "text/html; charset=utf-8" }, text);
  return typeof body === "string" ? html(body) : body.then(html);
}
async function deskResponse(status: number, body: string | Promise<string>): Promise<Response> {
  return answer(status, { ...COPY_HEADERS, "Content-Type": "text/html; charset=utf-8" }, await body);
}
const json = (status: number, body: object): Response => answer(status, { "Content-Type": "application/json; charset=utf-8" }, JSON.stringify(body));
const seeOther = (location: string, more: Record<string, string> = {}): Response => answer(303, { Location: location, ...more }, null);
const isTestStudio = (setting: StudioSetting): boolean => setting.site === "test.iamreal.tw";
const tooMany = (setting: StudioSetting): Response => answer(429, { "Content-Type": "text/html; charset=utf-8", "Retry-After": String(RETRY_AFTER_SECONDS) }, tooManyRequestsPage(setting));

/**
 * Asks for a code for `email` and mails what came of it (accounts.ts,
 * `askCode`): the page that takes the code, or the form again (`again`) with
 * what went wrong. The same answer for an email with an account and for one
 * without.
 */
async function mailCode({ request, env, setting, limits }: Asked, email: string, signup: Signup | null, again: (problem: "limited" | "not_sent") => Promise<string>, showContactNotice = false): Promise<Response> {
  const accounts = accountsOf(env);
  const came = await accounts.askCode(email, networkOfRequest(request), signup, now().getTime(), limits);
  if (came.kind === "limited") return page(429, again("limited"));
  if (!(await sendMail(env, setting, email, came))) {
    if (came.kind === "code") await accounts.dropCode(email, came.code);
    return page(503, again("not_sent"));
  }
  return page(200, codePage(setting, email, signup, null, showContactNotice));
}

async function threadsChangeResponse(status: number, setting: StudioSetting, account: Account, typed?: string, problem?: Parameters<typeof changeThreadsPage>[3]): Promise<Response> {
  const headers = account.threadsChange?.confirmation.status === "waiting" ? COPY_HEADERS : STUDIO_HEADERS;
  return answer(status, { ...headers, "Content-Type": "text/html; charset=utf-8" }, await changeThreadsPage(setting, account, typed, problem));
}

/** Who asks for something of works: an account with confirmed Threads, and the token of its session, which the accounts' object goes by (accounts.ts). */
interface Designer {
  readonly token: string;
  readonly account: Account;
}

/** The account a request's session logs in, with the session's token; null without one. */
async function loggedIn({ request, env }: Asked): Promise<Designer | null> {
  const token = sessionTokenOf(request);
  const account = token === null ? null : await accountsOf(env).accountOf(token, now().getTime());
  return token === null || account === null ? null : { token, account };
}

/** A route available to an account with any current session. */
const forAccount =
  (answers: (asked: Asked, designer: Designer) => Promise<Response>) =>
  async (asked: Asked): Promise<Response> => {
    const designer = await loggedIn(asked);
    if (designer === null) return seeOther("/login");
    return answers(asked, designer);
  };

/** Work and settings routes require a confirmed Threads account. */
const forDesigner = (answers: (asked: Asked, designer: Designer) => Promise<Response>) =>
  forAccount((asked, designer) => hasConfirmedThreads(designer.account)
    ? answers(asked, designer)
    : Promise.resolve(seeOther("/")));

type WorkRequest = Asked & { readonly previewAccount: string | null; readonly designer?: string };

/** A route of one work: of the designer's own only. Another's, and one that is not there, are the same 404. */
const ofWork = (answers: (asked: WorkRequest, designer: Designer, work: Work) => Promise<Response>): ((asked: Asked) => Promise<Response>) =>
  forDesigner(async (asked, designer) => {
    const work = await accountsOf(asked.env).work(designer.token, asked.work, now().getTime());
    return work === null ? text(404, "not found\n") : answers({
      ...asked, previewAccount: designer.account.threads,
      designer: "designer" in designer.account && typeof designer.account.designer === "string" ? designer.account.designer : undefined,
    }, designer, work);
  });

/** Reads usage after the work's ownership has been checked. A failed read leaves the work page available. */
async function listedProofs(env: Env, code: string): Promise<{ listedAt?: string | null; proofs: readonly FaceProof[] | null }> {
  try {
    const result = await (env.BACK_END as unknown as AskedByStudio).proofsUsingFace(code, true);
    if (result !== null && "listedAt" in result) return result;
    return { proofs: result };
  } catch {
    return { proofs: null };
  }
}

/** Only the owner's status reply says that a face is banned. */
function wallStatus(status: ListingStatus): WallStatus {
  if (status.result !== "written") return "unknown";
  const { current } = status;
  if (current.state === "listed") return "listed";
  return current.state;
}

/** Read in batches so a long portfolio does not open all its RPCs at once. */
async function listingStatuses(env: Env, works: readonly Work[], view: { token: string } | { id: string; listedAt?: string | null }) {
  const listed = works.flatMap(({ id, listed }) => listed === null ? [] : [{ id, code: listed.code }]);
  const statuses = new Map<string, WallStatus>();
  const owner = "token" in view && await publicationTerms(env) ? view.token : null;
  for (let i = 0; i < listed.length; i += 4) {
    await Promise.all(listed.slice(i, i + 4).map(async ({ id, code }) => {
      if (owner) {
        const status = await listingStatus(env, id, { token: owner, time: now().getTime() });
        statuses.set(id, wallStatus(status));
        return;
      }
      const listedAt = "id" in view && id === view.id ? view.listedAt : (await listedProofs(env, code)).listedAt;
      statuses.set(id, listedAt === undefined ? "unknown" : listedAt === null ? "unlisted" : "listed");
    }));
  }
  return statuses;
}

async function showDesk({ env, setting, request }: Asked, { token, account }: Designer, problem: WorkProblem | null = null): Promise<Response> {
  const accounts = accountsOf(env);
  const time = now().getTime();
  const works = await accounts.works(token, time, "modified");
  const status = problem === null ? 200 : statusOf(problem);
  const query = new URL(request.url).searchParams;
  const [statuses, order] = await Promise.all([listingStatuses(env, works, { token }), readOrder(env, designerOf(account))]);
  const body = await deskPage(setting, account, works, problem, statuses, query.get("state"), order, query.get("order") === "saved");
  return answer(status, { ...(hasNewPictureForm(works) ? EDITOR_HEADERS : COPY_HEADERS), "Content-Type": "text/html; charset=utf-8" }, body);
}

async function showDetails(
  asked: WorkRequest, token: string, work: Work, problem: WorkProblem | null = null,
  { topics, typed, status = problem === null ? 200 : statusOf(problem) }: {
    topics?: Topics; typed?: WorkFields; status?: number;
  } = {},
): Promise<Response> {
  const choices = topics === undefined ? await readTopics(asked.env.BACK_END) : topics;
  const body = await submitPage(asked.setting, work, problem, { publication: await publicationTerms(asked.env), owner: asked.previewAccount, topics: choices, typed });
  return answer(status, { ...EDITOR_HEADERS, "Content-Type": "text/html; charset=utf-8" }, body);
}

function operationFailed(asked: WorkRequest, work: Work): Response {
  const query = wallQuery(new URL(asked.request.url).searchParams.get("state"));
  return answer(503, { ...COPY_HEADERS, "Content-Type": "text/html; charset=utf-8" },
    publicationPage(asked.setting, work, "failed", query));
}

function publicationResponse(asked: WorkRequest, work: Work, result: PublicationResult, query?: string): Response {
  if (result === "pending") return operationFailed(asked, work);
  if (result === "listed") return seeOther(workAddress(work.id) + (query ?? ""));
  return page(result === "refused" || result === "refused_picture" ? 409 : 200, publicationPage(asked.setting, work, result, query));
}

function unavailableWork(asked: WorkRequest, work: Work, mailFailed = false): Response {
  return page(503, publicationPage(asked.setting, work, mailFailed ? "unavailable_not_mailed" : "unavailable"));
}

/** Resolve the owner's stored operations. */
async function reloadWork(asked: WorkRequest, { token }: Designer, work: Work): Promise<Response> {
  const { env, setting } = asked;
  const { id } = work;
  const accounts = accountsOf(env);
  const time = now().getTime();
  let result: PublicationResult | undefined;
  if (work.state === "publishing") {
    const grant = await accounts.pendingPublication(token, id, time);
    if (!grant || grant.revision !== work.revision) return unavailableWork(asked, work);
    result = await publishWork(env, setting, grant, "settle");
  } else if (work.listed) {
    const checked = await publicationTerms(env) ? await listingStatus(env, id, { token, time }) : undefined;
    return showWork(asked, token, work, { checked });
  } else return showWork(asked, token, work);
  if (result === "pending") return unavailableWork(asked, work);
  const latest = await accounts.work(token, id, now().getTime());
  return latest ? showWork(asked, token, latest, { mailFailed: result === "not_mailed" }) : text(404, "not found\n");
}

async function showWork(
  asked: WorkRequest, token: string, work: Work,
  { problem = null, status = problem === null ? 200 : statusOf(problem), checked, mailFailed }: { problem?: WorkProblem | null; status?: number; checked?: ListingStatus; mailFailed?: boolean } = {},
): Promise<Response> {
  if (work.state === "publishing") return unavailableWork(asked, work);
  const accounts = accountsOf(asked.env);
  const time = now().getTime();
  const [works, initial, choices] = await Promise.all([
    mayChange(work) ? [] : accounts.works(token, time),
    checked ?? (work.state === "listed" || work.state === "approved" ? listingStatus(asked.env, work.id, { token, time }) : undefined),
    mayChange(work) ? null : readTopics(asked.env.BACK_END),
  ]);
  if (mayChange(work) && work.appearanceContrasts === undefined) {
    const picture = await accounts.picture(token, work.id, "whole", time);
    if (picture?.work.revision === work.revision) {
      const appearanceContrasts = await measureKept(picture.bytes);
      if (appearanceContrasts === null) {
        problem ??= "measurement";
      } else {
        await accounts.rememberAppearances(token, work, appearanceContrasts, time);
        work = { ...work, appearanceContrasts };
      }
    }
  }
  let listing = initial;
  let proofs: readonly FaceProof[] | null = null;
  if (work.listed && initial?.result === "written" && initial.current.state === "listed") {
    const usage = await listedProofs(asked.env, work.listed.code);
    // The work may have been taken down between reads.
    if (usage.listedAt !== undefined && usage.listedAt !== initial.current.at) {
      listing = await listingStatus(asked.env, work.id, { token, time: now().getTime() });
      if (listing.result === "written" && listing.current.state === "listed" && usage.listedAt !== listing.current.at) {
        listing = { result: "unknown" };
      }
    }
    proofs = usage.proofs;
  }
  const current = listing?.result === "written" ? listing.current : undefined;
  const listedAt = current === undefined || current.state === "listed" ? current?.at : null;
  const statuses = await listingStatuses(asked.env, works, { id: work.id, listedAt });
  if (work.state === "approved" && current) statuses.set(work.id, current.state);
  if (work.state === "listed") {
    const wallFilter = new URL(asked.request.url).searchParams.get("state");
    const selfUnlist = !!await publicationTerms(asked.env);
    if (!current) return unavailableWork(asked, work, mailFailed);
    const body = await workPage(asked.setting, work, problem, {
      previewAccount: asked.previewAccount, designer: asked.designer, wallFilter, topics: choices, works, statuses, mailFailed,
      listing, proofs, selfUnlist,
    });
    return answer(status, { ...(hasNewPictureForm(works) ? PICTURE_FORM_HEADERS : COPY_HEADERS), "Content-Type": "text/html; charset=utf-8" }, body);
  }
  const body = await workPage(asked.setting, work, problem, { previewAccount: asked.previewAccount, topics: choices, works, listing, statuses });
  const headers = mayChange(work) ? EDITOR_HEADERS : hasNewPictureForm(works) ? PICTURE_FORM_HEADERS : STUDIO_HEADERS;
  return answer(status, { ...headers, "Content-Type": "text/html; charset=utf-8" }, body);
}

function consentProblem(form: URLSearchParams, edition: string): WorkProblem | null {
  if (form.get("terms") !== edition) return "terms";
  if (form.get("rights") !== "yes") return "rights";
  if (form.get("agree") !== "yes") return "agree";
  return null;
}

async function deleteAccount({ request, setting, env, ctx }: Asked, { token, account }: Designer): Promise<Response> {
  const accounts = accountsOf(env);
  let problem: "confirm" | "unconfirmed" | undefined;
  if (request.method === "POST") {
    const form = await formOf(request);
    if (form === null) return text(400, "bad request\n");
    problem = "confirm";
    if (form.get("confirm") === "yes") {
      const closed = await accounts.deleteAccount(token, now().getTime());
      if (closed === "done") reportReviewCounts(env, ctx);
      if (closed !== "unconfirmed") return seeOther("/login", { "Set-Cookie": NO_SESSION_COOKIE });
      problem = "unconfirmed";
    }
  }
  const listed = (await accounts.works(token, now().getTime())).filter(work => work.listed !== null).map(work => work.name);
  return page(problem === "unconfirmed" ? 503 : problem ? 400 : 200, deleteAccountPage(setting, account, { listed, problem }));
}

async function editTopics(asked: WorkRequest, { token }: Designer, work: Work): Promise<Response> {
  const { env, setting, request, designer } = asked;
  if (!work.listed || !designer || !await publicationTerms(env)) return text(404, "not found\n");
  const query = wallQuery(new URL(request.url).searchParams.get("state"));
  const detail = workAddress(work.id) + query;
  const read = async () => listingStatus(env, work.id, { token, time: now().getTime() });
  const status = await read();
  if (status.result !== "written") return request.method === "POST" ? operationFailed(asked, work) : seeOther(detail);
  const topics = listedTopics(status);
  const refused = () => page(409, topicsPage(setting, work, query, null, "refused"));
  if (!topics) return refused();
  if (request.method === "GET") return page(200, topicsPage(setting, work, query, topics));
  const form = await formOf(request);
  if (!form || form.getAll("version").length !== 1 || form.size !== 1 + form.getAll("subject").length) return text(400, "bad request\n");
  const subjects = form.getAll("subject");
  if (form.get("version") !== topics.version) return page(409, topicsPage(setting, work, query, topics, "stale"));
  if (!allowedSubjects(subjects, topics.choices)) return page(409, topicsPage(setting, work, query, topics, "invalid"));
  if (!subjects.length) return page(400, topicsPage(setting, work, query, topics, "missing"));
  const change = { designer, code: work.listed.code, version: topics.version, subjects };
  const operation = await topicOperation(work.id, change);
  let result: TopicResult;
  try {
    result = await (env.BACK_END as unknown as AskedByStudio).changeTopics({ ...change, operation });
  } catch {
    result = "unavailable";
  }
  if (result === "saved") return seeOther(detail + "#topics");
  if (result === "refused") return refused();
  // Memberships and their receipt commit together. Reload reads the current
  // selection without replaying this edit, even if a newer edit has won.
  if (result !== "stale") return operationFailed(asked, work);
  const latest = await read();
  if (latest.result !== "written") return operationFailed(asked, work);
  const current = listedTopics(latest);
  return current ? page(409, topicsPage(setting, work, query, current, "stale")) : refused();
}

/**
 * Stops or resumes the offering of the designer's own listed work (ADR-0043,
 * 停止提供), in the review flow too. The operation comes from the work, the
 * version and the action: the same form sent again, from another tab or
 * after a lost reply, makes the change once and is answered as made.
 */
async function changeOffering(asked: WorkRequest, { token }: Designer, work: Work): Promise<Response> {
  const { env, request, designer } = asked;
  if (!work.listed || !designer) return text(404, "not found\n");
  const form = await formOf(request);
  const version = Number(form?.get("version"));
  const action = form?.get("action");
  if (!form || form.size !== 2 || !Number.isSafeInteger(version) || version < 1 || String(version) !== form.get("version") ||
      (action !== "stop" && action !== "resume")) return text(400, "bad request\n");
  const change = { designer, code: work.listed.code, version, action } as const;
  const query = { ...change, operation: await offeringOperation(work.id, change) };
  const backEnd = env.BACK_END as unknown as AskedByStudio;
  const ask = async (method: "offer" | "offeringStatus"): Promise<OfferingStatus> => {
    try {
      return await backEnd[method](query);
    } catch {
      return { result: "unavailable" };
    }
  };
  // A lost reply may hide a change that was made: read the same operation's status once before saying it failed.
  let status = await ask("offer");
  if (status.result === "unavailable") status = await ask("offeringStatus");
  if (status.result === "written") return seeOther(workAddress(work.id) + wallQuery(new URL(request.url).searchParams.get("state")) + "#offering");
  if (status.result === "stale" || status.result === "refused") return showWork(asked, token, work, { problem: "unlist_changed", status: 409 });
  return showWork(asked, token, work, { problem: "offering_unavailable" });
}

/** The designer number of an account, once a work of it was listed. */
const designerOf = (account: Account): string | undefined =>
  "designer" in account && typeof account.designer === "string" ? account.designer : undefined;

/** The order of the designer's faces (#1698): empty before any is listed; null if the back end does not answer. */
async function readOrder(env: Env, designer: string | undefined): Promise<DesignerOrder | null> {
  if (designer === undefined) return [];
  try {
    return await (env.BACK_END as unknown as AskedByStudio).designerOrder(designer);
  } catch {
    return null;
  }
}

/** The faces in this order with the works of the account they are of. */
async function orderItems(env: Env, token: string, order: readonly { code: string; shown: boolean }[]): Promise<OrderItem[]> {
  const works = new Map((await accountsOf(env).works(token, now().getTime())).flatMap((work) => work.listed ? [[work.listed.code, work] as const] : []));
  return order.map(({ code, shown }) => ({ code, shown, work: works.get(code) ?? null }));
}

/** The order as the back end has it now, with what the page says of it. */
async function showOrder({ env, setting, request }: Asked, { token, account }: Designer, note: OrderNote | null = null, status = 200): Promise<Response> {
  const order = await readOrder(env, designerOf(account));
  const items = order === null ? null : await orderItems(env, token, order);
  const state = new URL(request.url).searchParams.get("state");
  return deskResponse(order === null ? 503 : status, orderPage(setting, account, { items, previous: order?.map((f) => f.code) ?? [], state, note }));
}

/**
 * A move of one face, answered with the order moved and not saved; or the
 * order saved, if it was made of the order as the back end has it still. A
 * save whose reply is lost is read back once: saved, if the order is it.
 */
async function changeOrder(asked: Asked, designer: Designer): Promise<Response> {
  const { env, request, setting } = asked;
  const number = designerOf(designer.account);
  const state = new URL(request.url).searchParams.get("state");
  const form = await formOf(request);
  if (!form || !number || [...form.keys()].some((key) => !["previous", "face", "hidden", "move", "save"].includes(key))) return text(400, "bad request\n");
  const [previous, faces, hidden] = (["previous", "face", "hidden"] as const).map((key) => form.getAll(key));
  const move = form.getAll("move");
  const save = form.getAll("save");
  if (![...previous!, ...faces!, ...hidden!].every(isFaceCode) || previous!.length !== faces!.length || move.length + save.length !== 1 ||
      (save.length === 1 && save[0] !== "yes")) return text(400, "bad request\n");
  const items = async (order: readonly string[]) => orderItems(env, designer.token, order.map((code) => ({ code, shown: !hidden!.includes(code) })));
  if (move.length === 1) {
    const next = moved(faces!, move[0]!);
    if (next === null) return text(400, "bad request\n");
    return deskResponse(200, orderPage(setting, designer.account, { items: await items(next), previous: previous!, state, note: "moved", focus: move[0] as Move }));
  }
  const backEnd = env.BACK_END as unknown as AskedByStudio;
  let result: OrderResult;
  try {
    result = await backEnd.changeOrder({ designer: number, previous: previous!, faces: faces! });
  } catch {
    result = "unavailable";
  }
  if (result === "unavailable") {
    const current = await readOrder(env, number);
    if (current !== null && current.length === faces!.length && current.every((f, i) => f.code === faces![i])) result = "saved";
  }
  if (result === "saved") return seeOther(orderReturnAddress(state, "saved"));
  if (result === "unavailable") return deskResponse(503, orderPage(setting, designer.account, { items: await items(faces!), previous: previous!, state, note: "unavailable" }));
  return showOrder(asked, designer, "stale", 409);
}

/** What a change of a work is answered that was not made: submitted meanwhile, or gone. */
const notChanged = (asked: WorkRequest, token: string, now: Work | null): Response | Promise<Response> =>
  now === null ? text(404, "not found\n") : showWork(asked, token, now, { problem: "locked" });

const WORK_STATUS: Readonly<Partial<Record<WorkProblem, number>>> = { too_large: 413, works: 409, locked: 409, kept: 409, delete_changed: 409, missing: 409, changed: 409, save_changed: 409, offering_unavailable: 503, studio_full: 503, uploads: 429, busy: 503 };
const statusOf = (problem: WorkProblem): number => WORK_STATUS[problem] ?? 400;

const workAddress = (id: string): string => `/works/${id}`;
const image = (bytes: Uint8Array): Response => answer(200, { "Content-Type": "image/png" }, bytes as Uint8Array<ArrayBuffer>);

/** One of the pictures kept of a work, with the work, made into the image that is answered. */
const pictureOf = (kind: PictureKind, made: (bytes: Uint8Array, work: Work) => Promise<Uint8Array> = async (bytes) => bytes): ((asked: Asked) => Promise<Response>) =>
  forDesigner(async ({ request, env, work: id }, { token }) => {
    const kept = await accountsOf(env).picture(token, id, kind, now().getTime());
    const pictureVersion = new URL(request.url).searchParams.get("picture");
    if (kept === null || (pictureVersion !== null && pictureVersion !== String(kept.work.pictureVersion))
        || (kind === "whole" && (pictureVersion === null || !mayChange(kept.work)))) {
      return text(404, "not found\n");
    }
    return image(await made(kept.bytes, kept.work));
  });

/** The card of one of the accounts the words are measured with, on a work. */
const preview = (account: string): ((asked: Asked) => Promise<Response>) => pictureOf("copy", (copy, work) => previewOf(copy, work, work.contrasts, account));

/** The uploads this copy of the Worker works on now. */
const UPLOADS = new Uploads();

/**
 * An upload, for a work more (`another`) or for one there is: `takes` gets
 * its file, and `refused` answers why there is none. Counted, and looked at
 * for whether it may be uploaded, before anything of it is read.
 */
async function upload({ request, env }: Asked, { token }: Designer, another: boolean, refused: (problem: WorkProblem) => Response | Promise<Response>, takes: (form: PictureUpload) => Promise<Response>, operation: string | null = null): Promise<Response> {
  const done = UPLOADS.start(now().getTime());
  if (done === null) return refused("busy");
  try {
    const admission = await accountsOf(env).mayUpload(token, another, now().getTime(), operation);
    if (admission !== null) return typeof admission === "string" ? await refused(admission) : json(200, admission);
    const form = await pictureUploadOf(request, FACE_MOST_BYTES);
    if (form === null) return text(400, "bad request\n");
    return await (typeof form === "string" ? refused(form) : takes(form));
  } finally {
    done();
  }
}

const COPY_REGISTRATION_SCRIPT = `
const message = document.getElementById("registration-message");
const button = document.getElementById("copy-registration");
const status = document.getElementById("registration-copy-status");
button.hidden = false;
button.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(message.value);
    status.textContent = button.dataset.copied;
  } catch {
    message.select();
    status.textContent = button.dataset.failed;
  }
});
`;

/** What each route of STUDIO_ROUTES (routes.ts) answers: one for each, and no other. */
const ANSWERS: { readonly [K in RouteKey]: (asked: Asked) => Promise<Response> } = {
  "GET /": async (asked) => {
    const { setting } = asked;
    const designer = await loggedIn(asked);
    if (designer === null) return seeOther("/login");
    const { threads, registration } = designer.account;
    if (threads === null) return page(200, completeThreadsPage(setting));
    if (registration === undefined) return new URL(asked.request.url).searchParams.has("arrange")
      ? showOrder(asked, designer) : showDesk(asked, designer);
    return answer(200, { ...(registration.status === "waiting" ? COPY_HEADERS : STUDIO_HEADERS), "Content-Type": "text/html; charset=utf-8" }, await registrationPage(setting, threads, registration));
  },
  "POST /": async (asked) => new URL(asked.request.url).searchParams.has("arrange")
    ? forDesigner(changeOrder)(asked) : text(404, "not found\n"),
  "GET /account": forDesigner(async ({ setting }, { account }) => deskResponse(200, accountSettingsPage(setting, account))),
  "GET /account/email": forDesigner(async ({ setting }) => page(200, emailChangePage(setting))),
  "POST /account/email": forDesigner(async ({ request, env, setting, limits, ctx }, { token }) => {
    const form = await formOf(request);
    if (form === null) return text(400, "bad request\n");
    const typed = form.get("email") ?? "";
    const email = emailOf(typed);
    if (email === null) return page(400, emailChangePage(setting, typed, "email"));
    const accounts = accountsOf(env);
    const result = await accounts.askEmailChange(token, email, networkOfRequest(request), now().getTime(), limits);
    if (result === "gone") return seeOther("/login");
    if (result === "limited") return page(429, emailChangePage(setting, typed, result));
    // An unavailable address gets the same answer. Email delivery must not
    // change either the status or timing that the requester can observe.
    if (typeof result !== "string") {
      ctx.waitUntil((async () => {
        if (!(await sendMail(env, setting, email, { kind: "email_change_code", code: result.code }))) {
          await accounts.dropEmailChange(token, email, result.code, now().getTime());
        }
      })());
    }
    return page(200, emailChangeCodePage(setting, email));
  }),
  "POST /account/email/code": forDesigner(async ({ request, env, setting }, { token, account }) => {
    const form = await formOf(request);
    if (form === null) return text(400, "bad request\n");
    const email = emailOf(form.get("email"));
    if (email === null) return text(400, "bad request\n");
    const code = (form.get("code") ?? "").trim();
    if (!/^[0-9]{6}$/.test(code)) return page(400, emailChangeCodePage(setting, email, "code"));
    const changed = await accountsOf(env).changeEmail(token, email, code, now().getTime());
    if (changed === "gone") return seeOther("/login");
    if (changed === "code") return page(400, emailChangeCodePage(setting, email, changed));
    if (changed === "email_taken") return page(409, emailChangePage(setting, email, changed));
    if (!(await sendMail(env, setting, changed.previousEmail, { kind: "email_changed" }))) {
      return deskResponse(200, accountSettingsPage(setting, { ...account, email }, "notice_failed"));
    }
    return seeOther("/account");
  }),
  "GET /account/delete": forAccount(deleteAccount),
  "POST /account/delete": forAccount(deleteAccount),
  "GET /signup": async ({ setting }) => page(200, signupPage(setting)),
  "POST /signup": async (asked) => {
    const { request, setting } = asked;
    const form = await formOf(request);
    if (form === null) return text(400, "bad request\n");
    const typed = { email: form.get("email") ?? "", threads: form.get("threads") ?? "" };
    const email = emailOf(typed.email);
    if (email === null) return page(400, signupPage(setting, typed, "email"));
    const threads = threadsOf(typed.threads);
    if (threads === null) return page(400, signupPage(setting, typed, "threads"));
    const problem = await confirmThreads(asked.env, threads);
    if (problem !== null) return page(problem === "proof_unavailable" ? 503 : 400, signupPage(setting, typed, problem));
    return mailCode(asked, email, { threads }, (problem) => signupPage(setting, typed, problem), form.get("contact_notice") !== "shown");
  },
  "POST /threads": async (asked) => {
    const { request, setting, env } = asked;
    const designer = await loggedIn(asked);
    if (designer === null) return seeOther("/login");
    if (designer.account.threads !== null) return seeOther("/");
    const form = await formOf(request);
    if (form === null) return text(400, "bad request\n");
    const typed = form.get("threads");
    const threads = threadsOf(typed);
    if (threads === null) return page(400, completeThreadsPage(setting, typed ?? "", "threads"));
    const problem = await confirmThreads(env, threads);
    const result = problem ?? await accountsOf(env).completeThreads(designer.token, threads);
    if (result === "saved") reportReviewCounts(env, asked.ctx);
    if (result === "saved" || result === "gone") return seeOther("/");
    return page(result === "proof_unavailable" ? 503 : 400, completeThreadsPage(setting, typed ?? "", result));
  },
  "POST /threads/code": forAccount(async ({ env, ctx }, { token }) => {
    if (await accountsOf(env).renewThreadsCode(token, now().getTime())) reportReviewCounts(env, ctx);
    return seeOther("/");
  }),
  "GET /copy-registration.js": async () => answer(200, { "Content-Type": "text/javascript; charset=utf-8" }, COPY_REGISTRATION_SCRIPT),
  "GET /threads/change": forDesigner(async ({ setting }, { account }) => threadsChangeResponse(200, setting, account)),
  "POST /threads/change": forDesigner(async ({ request, setting, env, ctx }, { account, token }) => {
    const form = await formOf(request);
    if (form === null) return text(400, "bad request\n");
    const rawRevision = form.get("revision") ?? "";
    const revision = Number(rawRevision);
    const action = form.get("action") ?? "request";
    if (!/^\d+$/.test(rawRevision) || !Number.isSafeInteger(revision) || (action !== "request" && action !== "renew" && action !== "cancel")) return text(400, "bad request\n");
    const typed = form.get("threads") ?? "";
    const threads = threadsOf(typed);
    if (threads === null) return threadsChangeResponse(400, setting, account, typed, "threads");
    const accounts = accountsOf(env);
    const result = await accounts.changeThreads(token, threads, revision, action);
    if (result === "confirmation_updated") {
      reportReviewCounts(env, ctx);
      return seeOther(action === "cancel" ? "/account" : "/threads/change");
    }
    if (typeof result === "object") {
      reportReviewCounts(env, ctx);
      return await sendMail(env, setting, result.email, { kind: "threads_confirmed" })
        ? seeOther("/account")
        : page(502, threadsChangeMailProblemPage(setting));
    }
    if (result === "saved") return seeOther("/account");
    if (result === "gone") return seeOther("/login");
    const current = await accounts.accountOf(token, now().getTime());
    if (current === null) return seeOther("/login");
    const status = result === "proof_unavailable" || result === "change_unavailable" ? 503
      : result === "no_proof" ? 400 : 409;
    return threadsChangeResponse(status, setting, current, typed, result === "change_pending" ? "change_unavailable" : result);
  }),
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
  "POST /login/code": async ({ request, env, setting, ctx }) => {
    const form = await formOf(request);
    if (form === null) return text(400, "bad request\n");
    const email = emailOf(form.get("email"));
    if (email === null) return text(400, "bad request\n");
    const code = (form.get("code") ?? "").trim();
    // What the sign-up form said, which the page carries: for its button that asks for another code, and for the
    // account, which is made only of what the page it is made from carried (accounts.ts, `tryCode`).
    const threads = threadsOf(form.get("threads"));
    const signup = threads === null ? null : { threads };
    const signupNoticeShown = form.get("contact_notice") === "shown";
    const showContactNotice = signup !== null && !signupNoticeShown;
    if (!/^[0-9]{6}$/.test(code)) return page(400, codePage(setting, email, signup, "code", showContactNotice));
    if (signup !== null) {
      const problem = await confirmThreads(env, signup.threads);
      if (problem === "proof_unavailable") return page(503, codePage(setting, email, signup, problem, showContactNotice));
      if (problem !== null) return page(400, signupPage(setting, { email, threads: signup.threads }, problem));
    }
    const login = await accountsOf(env).tryCode(email, code, signup, now().getTime(), {
      shownAtSignup: signupNoticeShown,
      showAtLogin: isTestStudio(setting),
    });
    if (login === "contact_notice") return page(200, codePage(setting, email, signup, null, true));
    if (login === null) return page(400, codePage(setting, email, signup, "code", showContactNotice));
    if (login.registered) reportReviewCounts(env, ctx);
    const headers = { "Set-Cookie": sessionCookie(login.token, SESSION_MS / 1000) };
    return login.showContactNotice
      ? answer(200, { ...headers, "Content-Type": "text/html; charset=utf-8" }, contactNoticePage(setting))
      : seeOther("/", headers);
  },
  "POST /logout": async ({ request, env }) => {
    const token = sessionTokenOf(request);
    if (token !== null) await accountsOf(env).logout(token);
    return seeOther("/login", { "Set-Cookie": NO_SESSION_COOKIE });
  },
  "GET /works/upload": forDesigner(async ({ request, env }, { token }) => {
    const operation = new URL(request.url).searchParams.get("operation");
    if (operation !== null && !isUploadOperation(operation)) return text(400, "bad request\n");
    const status = await accountsOf(env).draftUploadStatus(token, now().getTime(), operation);
    return status === null ? seeOther("/login") : json(200, status);
  }),
  "POST /works": forDesigner(async (asked, designer) => {
    const operation = new URL(asked.request.url).searchParams.get("operation");
    if (operation !== null && !isUploadOperation(operation)) return text(400, "bad request\n");
    const accounts = accountsOf(asked.env);
    const refused = (problem: WorkProblem) => operation === null ? showDesk(asked, designer, problem)
      : json(statusOf(problem), { problem, message: WORK_PROBLEMS[problem] });
    const addedWork = (added: DraftUploadResult) => operation !== null ? json(201, added)
      : "id" in added ? seeOther(workAddress(added.id)) : text(409, "draft deleted\n");
    return upload(asked, designer, true, refused, async ({ picture }) => {
      const taken = await takePicture(picture);
      if (typeof taken === "string") return refused(taken);
      const choice = firstAppearance(taken.contrasts);
      if (choice === null) return refused("measurement");
      const words = wordsForAppearance(choice);
      const added = await accounts.addWork(designer.token, { name: "", subjects: [], ...words }, taken.contrasts, taken.pictures, now().getTime(), operation);
      return typeof added === "string" ? refused(added) : addedWork(added);
    }, operation);
  }),
  "GET /works/:work": ofWork(reloadWork),
  "POST /works/:work": ofWork(async (asked, { token }, work) => {
    const { request, env } = asked;
    const accounts = accountsOf(env);
    const autosave = request.headers.get("Accept") === "application/json";
    const saveProblem = (problem: WorkProblem): Response => json(statusOf(problem), { message: WORK_PROBLEMS[problem] });
    if (!mayChange(work)) return autosave ? saveProblem("locked") : notChanged(asked, token, work);
    const form = await formOf(request);
    if (form === null || hasSeriesField(form)) return text(400, "bad request\n");
    const appearance = form.get("appearance");
    if (appearance !== null && !isAppearance(appearance)) return text(400, "bad request\n");
    const ink = appearance === null ? form.get("ink") : appearance === "ink" ? "dark" : "light";
    if (ink !== "light" && ink !== "dark") return text(400, "bad request\n");
    const step = form.get("step");
    const versioned = autosave || appearance !== null || step !== null;
    const saveChanged = async (): Promise<Response> => {
      if (autosave) return saveProblem("save_changed");
      const current = await accounts.work(token, work.id, now().getTime());
      if (!current || !mayChange(current)) return notChanged(asked, token, current);
      return step === "details" ? showDetails(asked, token, current, "changed") : showWork(asked, token, current, { problem: "changed" });
    };
    if (versioned && form.get("revision") !== String(work.revision)) return saveChanged();
    const name = step === "canvas" ? work.name : (form.get("name") ?? "").trim();
    const shade = appearance === null ? form.get("shade") : appearance === "ink" ? null : appearance;
    if (shade !== null && shade !== "yes" && !isShade(shade)) return text(400, "bad request\n");
    // Autosave sends the remembered level even if it was chosen just before
    // switching to dark ink. Older form posts omit or ignore it with dark ink.
    const selected = ink === "dark" && !autosave ? null : shade === "yes" ? readShade(true)! : shade;
    const topics = await readTopics(env.BACK_END);
    const subjects = step === "canvas" ? [] : form.getAll("subject");
    // Each checkbox occurs once. A duplicate is a malformed form, not a retired topic.
    if (new Set(subjects).size !== subjects.length) return text(400, "bad request\n");
    const keepSubjects = step === "canvas" || !subjects.length && form.get("keep-subjects") === "yes";
    const requested = form.get("crop");
    if (requested !== null && (step !== "canvas" || requested !== "" && !validCrop(requested))) return text(400, "bad request\n");
    const fieldsOf = (of: Work): WorkFields => {
      const crop = requested ?? of.crop;
      return { name, ink, shade: selected ?? of.shade, ...(crop && { crop }), subjects: keepSubjects ? of.subjects : subjects };
    };
    const refused = (problem: WorkProblem): Response | Promise<Response> =>
      autosave ? saveProblem(problem) : showDetails(asked, token, work, problem, { typed: fieldsOf(work), topics });
    if (subjects.length && !allowedSubjects(subjects, topics)) return refused(topics === null ? "unavailable" : topics.length ? "stale" : "empty");
    if (name !== "" && !isWords(name, WORK_NAME_MOST)) return refused("name");
    // Use measurements of the same picture as the revision being saved.
    let of: Work | null = work;
    for (; of !== null && mayChange(of); of = await accounts.work(token, work.id, now().getTime())) {
      const fields = fieldsOf(of);
      let contrasts = of.appearanceContrasts;
      if (!completeAppearances(contrasts)) {
        const whole = await accounts.picture(token, work.id, "whole", now().getTime());
        if (whole?.work.revision !== of.revision) {
          if (versioned) return saveChanged();
          continue;
        }
        const measured = await measureKept(whole.bytes);
        if (measured === null) return refused("measurement");
        contrasts = measured;
      }
      const saved = await accounts.changeWork(token, of, fields, contrasts, null, now().getTime());
      if (typeof saved !== "string") {
        return autosave ? json(200, savedSettings(saved, topics, !!await publicationTerms(env))) : seeOther(workAddress(work.id) + (step === "details" ? "/submit" : ""));
      }
      if (versioned) return saveChanged();
    }
    return notChanged(asked, token, of);
  }),
  "POST /works/:work/picture": ofWork(async (asked, designer, work) => {
    const { env, request } = asked;
    const accounts = accountsOf(env);
    const interactive = request.headers.get("Accept") === "application/json";
    const refused = (problem: WorkProblem): Response | Promise<Response> => interactive
      ? json(statusOf(problem), { message: WORK_PROBLEMS[problem] })
      : showWork(asked, designer.token, work, { problem });
    if (!mayChange(work)) return refused("locked");
    if (new URL(request.url).searchParams.get("revision") !== String(work.revision)) return refused("save_changed");
    return upload(asked, designer, false, refused, async ({ picture }) => {
      const taken = await takePicture(picture);
      if (typeof taken === "string") return refused(taken);
      // A concurrent edit during measurement invalidates either form. Never retry on a newer revision.
      const saved = await accounts.changeWork(designer.token, work, work, taken.contrasts, taken.pictures, now().getTime());
      if (typeof saved === "string") {
        if (interactive) return refused("save_changed");
        const current = await accounts.work(designer.token, work.id, now().getTime());
        if (!current || !mayChange(current)) return notChanged(asked, designer.token, current);
        return showWork(asked, designer.token, current, { problem: "save_changed" });
      }
      return interactive ? json(200, savedPicture(saved, await readTopics(env.BACK_END))) : seeOther(workAddress(work.id));
    });
  }),
  "POST /works/:work/delete": ofWork(async (asked, { token }, work) => {
    const { request, env } = asked;
    const form = await formOf(request);
    if (form === null) return text(400, "bad request\n");
    if (form.get("confirm") !== "yes") return showWork(asked, token, work, { problem: "confirm" });
    if (form.get("revision") === String(work.revision) && await accountsOf(env).deleteWork(token, work, now().getTime())) {
      const state = form.get("state");
      return seeOther(state === null ? "/" : wallAddress(state) + "#quota");
    }
    const current = await accountsOf(env).work(token, work.id, now().getTime());
    if (!current) return seeOther("/");
    const problem = current.state === "approved" || current.state === "listed" ? "kept" : "delete_changed";
    return showWork(asked, token, current, { problem });
  }),
  "GET /works/:work/submit": ofWork(async (asked, { token }, work) => {
    const revision = new URL(asked.request.url).searchParams.get("revision");
    if (!mayChange(work)) return seeOther(workAddress(work.id));
    return showDetails(asked, token, work, revision !== null && revision !== String(work.revision) ? "changed" : null);
  }),
  "POST /works/:work/submit": ofWork(async (asked, { token }, work) => {
    const { request, env } = asked;
    const accounts = accountsOf(env);
    const form = await formOf(request);
    if (form === null || hasSeriesField(form)) return text(400, "bad request\n");
    if (work.state === "publishing") {
      if (form.has("action") && form.size !== 2) return text(400, "bad request\n");
      return seeOther(workAddress(work.id));
    }
    if (!mayChange(work)) return notChanged(asked, token, work);
    // Never apply consent to a different revision.
    if (form.get("revision") !== String(work.revision)) return showDetails(asked, token, work, "changed");
    const publication = await publicationTerms(env);
    const problem = form.has("publish") !== !!publication ? "terms" : consentProblem(form, publication?.hash ?? TERMS_SHA256);
    if (problem) return showDetails(asked, token, work, problem);
    const topics = await readTopics(env.BACK_END);
    if (!allowedSubjects(work.subjects, topics)) return showDetails(asked, token, work, null, { status: 409, topics });
    if (publication) {
      if (!asked.previewAccount || form.get("publish") !== asked.previewAccount || form.size !== 5) return showDetails(asked, token, work, "changed");
      const confirmed = await accounts.beginPublication(token, work.id, work.revision, asked.previewAccount, publication.hash, now().getTime());
      if (confirmed) return publicationResponse(asked, work, await publishWork(env, asked.setting, confirmed, "publish"));
      const current = await accounts.work(token, work.id, now().getTime());
      return current && mayChange(current) ? showDetails(asked, token, current, "changed") : seeOther(workAddress(work.id));
    }
    const came = await accounts.submitWork(token, work, TERMS_SHA256, now().getTime());
    if (came === "submitted") {
      reportReviewCounts(env, asked.ctx);
      return seeOther(workAddress(work.id));
    }
    const is = await accounts.work(token, work.id, now().getTime());
    return is !== null && mayChange(is) && (came === "missing" || came === "changed") ? showDetails(asked, token, is, came) : notChanged(asked, token, is);
  }),
  "GET /works/:work/topics": ofWork(editTopics),
  "POST /works/:work/topics": ofWork(editTopics),
  "POST /works/:work/offering": ofWork(changeOffering),
  "POST /works/:work/withdraw": ofWork(async (asked, { token }, work) => {
    const { request, env } = asked;
    const form = await formOf(request);
    if (form === null) return text(400, "bad request\n");
    const accounts = accountsOf(env);
    if (work.state === "in_review" && form.get("revision") === String(work.revision) && await accounts.withdrawWork(token, work, now().getTime())) return seeOther(workAddress(work.id));
    const current = await accounts.work(token, work.id, now().getTime());
    return current === null ? text(404, "not found\n") : showWork(asked, token, current, { status: 409 });
  }),
  "GET /works/:work/short.png": preview(CHECK_ACCOUNTS[0]),
  "GET /works/:work/long.png": preview(CHECK_ACCOUNTS[1]),
  "GET /works/:work/copy.png": pictureOf("copy"),
  "GET /works/:work/original.png": pictureOf("whole"),
  "GET /works/:work/thumbnail.png": pictureOf("thumbnail"),
  "GET /order": forDesigner(async () => seeOther(arrangeAddress(null))),
  "POST /order": forDesigner(changeOrder),
  "GET /guidelines": async (asked) => {
    const { setting } = asked;
    const designer = await loggedIn(asked);
    if (designer !== null && hasConfirmedThreads(designer.account)) {
      const desk = await deskNavigation(setting.host, designer.account, "/guidelines");
      return deskResponse(200, renderPage(setting, GUIDELINES_TITLE, GUIDELINES_CONTENT, { desk, reading: true }));
    }
    const indexable = setting.host === "studio.iamreal.tw";
    const body = renderPage(setting, GUIDELINES_TITLE, GUIDELINES_CONTENT, { indexable, trialFrom: "guidelines" });
    if (!indexable) return page(200, body);
    return new Response(body, { headers: { ...GUIDELINES_HEADERS, "Content-Type": "text/html; charset=utf-8" } });
  },
  "GET /guidelines/none.png": async () => image(await lilyExample("light", "none")),
  "GET /guidelines/light.png": async () => image(await lilyExample("light", "light")),
  "GET /guidelines/standard.png": async () => image(await lilyExample("light", "standard")),
  "GET /guidelines/deep.png": async () => image(await lilyExample("light", "deep")),
  "GET /guidelines/lily.png": async ({ request }) => {
    const code = new URL(request.url).searchParams.get("artwork");
    if (code === null) return image(await lilyExample("dark", "none"));
    const artwork = bundledArtwork(code);
    return artwork === null ? text(404, "not found\n") : image(artwork);
  },
  "GET /guidelines/low-contrast.svg": async () => answer(200, { "Content-Type": "image/svg+xml" }, LOW_CONTRAST),
  "GET /guidelines/assurance.svg": async () => answer(200, { "Content-Type": "image/svg+xml" }, ASSURANCE),
  "GET /studio.css": async () => answer(200, { "Content-Type": "text/css; charset=utf-8" }, STUDIO_CSS + STUDIO_UTILITIES),
  "GET /trial": async ({ setting }) => answer(200, { ...TRIAL_HEADERS, "Content-Type": "text/html; charset=utf-8" }, await trialPage(setting)),
  "GET /trial.js": async () => answer(200, { "Content-Type": "text/javascript; charset=utf-8" }, TRIAL_SCRIPT),
  "GET /trial.css": async () => answer(200, { "Content-Type": "text/css; charset=utf-8" }, TRIAL_CSS),
  "GET /desk.js": async () => answer(200, { "Content-Type": "text/javascript; charset=utf-8" }, DESK_SCRIPT),
  "GET /editor.js": async () => answer(200, { "Content-Type": "text/javascript; charset=utf-8" }, EDITOR_SCRIPT),
};

/**
 * Whether a request that changes something may: a browser says it is the
 * studio's own page that sent it. `Sec-Fetch-Site` is `same-origin` if it is
 * there, `Origin` is the request's own origin if it is there, and at least
 * one of the two is there: every browser sends both with a form's POST. A
 * login is by a cookie (the designer's session, or the one Access set for a
 * maintainer on the review pages) the browser sends with a form another site makes it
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
  async fetch(request: Request, env: Env, ctx: Pick<ExecutionContext, "waitUntil">): Promise<Response> {
    const setting: unknown = (env as { STUDIO?: unknown }).STUDIO;
    const limits = codeLimitsOf(env as unknown as Record<string, unknown>);
    if (!isStudioSetting(setting) || limits === null) {
      console.error(JSON.stringify({ event: "internal_error", where: "settings" }));
      return text(500, "internal error\n");
    }
    const url = new URL(request.url);
    if (url.hostname !== setting.host) return text(404, "not found\n");
    if (isReviewPath(url.pathname)) return review(request, env, setting, fromThisSite, ctx);
    if (!(await withinLimit(env, "studio", request))) return tooMany(setting);
    const found = routeOf(request.method, url.pathname);
    if (found === null) return text(404, "not found\n");
    const { route, key, work } = found;
    if (route.changes && !fromThisSite(request)) return text(403, "forbidden\n");
    if (route.code && !(await withinLimit(env, "codes", request))) return tooMany(setting);
    try {
      return await ANSWERS[key]({ request, env, setting, limits, work, ctx, key });
    } catch (e) {
      console.error(JSON.stringify({ event: "internal_error", where: "route", error: e instanceof Error ? e.name : "unknown" }));
      return text(500, "internal error\n");
    }
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    const setting: unknown = (env as { STUDIO?: unknown }).STUDIO;
    if (!isStudioSetting(setting)) {
      console.error(JSON.stringify({ event: "internal_error", where: "settings" }));
      return;
    }
    reportReviewCounts(env, ctx);
    await noticeNew(env, setting, now());
  },
} satisfies ExportedHandler<Env>;
