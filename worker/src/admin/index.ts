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
//   5. A change or a same-origin resource takes no request a browser says another
//      site sent, by `Sec-Fetch-Site` and `Origin`, and a maintainer's only
//      if it has one of them (`fromThisSite`), or 403: another site cannot
//      press a button for a maintainer who is logged in.
//   6. The route's answer: a page to a maintainer, JSON to the AI.
//
// A maintainer who is refused at 3 or 5 is answered a page too, in the same
// frame as every other (frame.tsx); before 2 nobody is known, and the answer
// is a line of text.
//
// The routes of the faces (README.md, "卡面的清單") are the maintainers'
// only: the AI's token lists, unlists and sets nothing.
//
// ADMIN_ROUTES is every path there is, and ANSWERS has an answer for each
// and no other; test/admin.test.ts goes through each of them, and fails when
// one is added that it does not list. Nothing
// here writes the connection log or counts anything, and no per-IP limit is
// counted: Access is in front, and the requests are the maintainers' and
// the AI's.
import { now } from "#target";
import { hexOf } from "iamreal-protocol/bytes.ts";
import { REASON_MOST, type Turn, cardProofsSwitchOf, isReason } from "../card-proofs-switch.ts";
import { isPauseReason, proofLogSettingsOf } from "../settings.ts";
import { SITE_HOSTS } from "../site-hosts.ts";
import { removeFromLocalCache } from "../local-cache.ts";
import { pageDataOfProofLog } from "../page-data.ts";
import { isThreadsUsername, prefixes } from "../pages/proof.ts";
import { publicSiteRoot } from "../pages/layout.ts";
import { facePagePath } from "../pages/face-links.ts";
import { thumbnailOf } from "../face-copies.ts";
import { faceKey, isFaceCode, FACE_MOST_BYTES, PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, type ListRefusal, type Setting, type Step, archivedFaceKey, facePageCopyKey, faceSmallPath, faceThumbnailPath, isCode } from "../face-list.ts";
import { OFFICIAL } from "../generated-id.ts";
import { cardFacesOf } from "../card-faces.ts";
import { type FaceHandling, checkFaceListing, facesOf, publishFaceListing } from "../faces.ts";
import { SCREENSHOTS_MOST } from "../feedback-limits.ts";
import { workspaceHeaders, ADMIN_HEADERS, ADMIN_THUMBNAIL_CACHE, EVERY_RESPONSE } from "../headers.ts";
import { readPng } from "../png-read.ts";
import { type Identity, identityOf } from "./access.ts";
import { ISSUE, type Listed, MOST_ISSUES, type Marks, NAME, changeMarks, deleteFeedback, isState, glanceOf, listFeedback, markFeedback, readFeedbackOf, readScreenshot, receivedOf, relatedReports, reportedFaceCode, setState } from "./feedback-store.ts";
import { SETTING_PROBLEMS, arrangePage, faceIdIn, listId } from "./arrange-page.ts";
import { BAN_REASON_MOST, isSubmission } from "../face-hold.ts";
import { banPage, offeringPage } from "./face-actions.tsx";
import { AUTHORIZATION_REQUIRED, type FaceForm, LISTING_COPY, RELIST_PROBLEMS, categoriesFor, chosenCount, facesPage, historyOf, listFacePage, listProblem, officialPreview, relistPage, unconfirmedFacePage } from "./faces-page.ts";
import { taiwanDate, taiwanTimeWithZone } from "./time.ts";
import { type Account, type Review, type Row, lookupName } from "./account-lookup.ts";
import type { Order } from "../arrangement.ts";
import arrangementAssets from "./arrangement-assets.ts";
import faceAssets from "./face-assets.ts";
import feedbackAssets from "./feedback-assets.ts";
import assets from "./account-assets.ts";
import { html } from "../pages/html.ts";
import { type Frame, layout, sectionOf } from "./frame.tsx";
import { type ListItem, type ListShown, type Switches, cardProofsOf, cardProofsPage, cardWarning, confirmSwitchPage, deletion, feedbackPage, feedbackUnavailablePage, type Marked, listPage, noPage, overviewPage, problemPage } from "./pages.ts";
import { FEEDBACK_COPY } from "./feedback-copy.ts";
import { patrolService } from "./patrol-service.ts";
import { patrolQueue, pendingPatrolCount, readPatrolCases, resolveConcern, unresolvedCount } from "./face-patrol.ts";
import { caseAddress, faceDetailsAddress, patrolPage, staleCasePage } from "./patrol-page.ts";
import { readReviewCounts } from "./review-counts.ts";
import { displayStopsOf } from "../display-stops.ts";
import { proofLogOf } from "../proof-log.ts";
import { changeRedaction, REDACTIONS_PATH, redactionsPage, type Waiting } from "./redactions.ts";
import { DISPLAY_STOPS_PATH, type Places, REPLY_PROBLEMS, type StopForm, officialForm, singleChoiceStopCount } from "./display-stops.ts";
import { officialDonePage, officialPreviewPage, officialStopsPage } from "./display-stops-page.tsx";
import { changeFromReply, proofId } from "./owner-settings.ts";
import { ADMIN_ROUTES, type AdminRoute, type RouteKey } from "./routes.ts";
import { type AdminSetting, isAdminSetting } from "./setting.ts";
import { ADMIN_CSS } from "./style.ts";
import { ADMIN_UTILITIES } from "./utilities.ts";
import { DEFAULT_FILTER, OVERVIEW, STATE_NAMES, type View, type FeedbackCursor, aroundIn, feedbackAddress, feedbackCursor, feedbackListAddress, inView, viewAddress, viewOf } from "./views.ts";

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
/** The most feedback marked at once: a page of the list, whose names fit in a form (MAX_FORM_BYTES). */
const MARKED_AT_ONCE = LIST_PAGE;
/** How many characters of a feedback's text the list shows. */
const OPENING_CHARS = 80;
/** The largest form read, in bytes, but the one that lists a face (MAX_FACE_FORM_BYTES): a few fields, the longest a list of issues, of faces' codes or of MARKED_AT_ONCE feedback's names (about 2,400 bytes). */
const MAX_FORM_BYTES = 4096;

/** A request whose identity is known. */
interface Asking {
  readonly request: Request;
  readonly url: URL;
  readonly env: Env;
  readonly setting: AdminSetting;
  /** Who asked: a maintainer is answered pages, the AI JSON. */
  readonly who: Identity;
}

/** The same, of a route: with what its path holds. */
interface Asked extends Asking {
  /** The feedback's name, for a route with `{name}`. */
  readonly name: string;
  /** The screenshot's number, 1 to SCREENSHOTS_MOST, for a route with `{n}`. */
  readonly n: number;
  /** The face's code, for a route with `{code}`. */
  readonly code: string;
}

const answer = (status: number, headers: Record<string, string>, body: BodyInit | null): Response => new Response(body, { status, headers: { ...headers, ...ADMIN_HEADERS, ...EVERY_RESPONSE } });
const text = (status: number, body: string): Response => answer(status, { "Content-Type": "text/plain; charset=utf-8" }, body);
/** A page of the admin; its frame is written asynchronously (frame.tsx, `layout`). */
const page = async (status: number, body: string | Promise<string>): Promise<Response> => answer(status, { "Content-Type": "text/html; charset=utf-8" }, await body);
const seeOther = (location: string): Response => answer(303, { Location: location }, null);
const json = (status: number, body: unknown): Response => answer(status, { "Content-Type": "application/json; charset=utf-8" }, `${JSON.stringify(body)}\n`);

/** The setting CARD_PROOFS_PAUSED as it is, not checked: the admin says what the API does with a value it does not take. */
function pausedSettingOf(env: Env): unknown {
  return (env as { CARD_PROOFS_PAUSED?: unknown }).CARD_PROOFS_PAUSED;
}

/** What `read` gives, or null if it fails, with a line in the log: the frame of a page is there without what it would say, so that a bucket that cannot be read does not keep a maintainer from the switch; and a face is unlisted whether its cards can be counted or not. */
async function orNull<T>(what: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (e) {
    console.error(JSON.stringify({ event: "internal_error", page: "admin", where: what, error: e instanceof Error ? e.name : "unknown" }));
    return null;
  }
}

/** Every feedback with its marks, or null if the bucket cannot be listed. */
const listedOrNull = (env: Env): Promise<Listed[] | null> => orNull("feedback_list", () => listFeedback(env.CONNECTION_LOG));
/** The public site of this environment, whose face links a report starts with; null for a Worker of no such site. */
const siteRootOf = (env: Env): string | null => {
  const kind = env.PROOF_LOG_KIND;
  return kind === "test" || kind === "production" ? publicSiteRoot({ host: SITE_HOSTS[kind] }) : null;
};
/** A face's public page on that site, the link a report of it starts with; null for a Worker of no such site. */
const publicFaceAddress = (env: Env, code: string): string | null => {
  const root = siteRootOf(env);
  return root === null ? null : new URL(facePagePath(code), root).href;
};
/** The two switches that stop card proofs, the admin's null if it cannot be read. */
const switchesOf = async (env: Env): Promise<Switches> => ({ admin: await orNull("card_proofs_switch", async () => cardProofsSwitchOf(env).state()), setting: pausedSettingOf(env) });

/** What the frame of the page that answers `asked` says (frame.tsx), from what the route read already (`known`) and the rest read now. */
async function frameOf({ env, setting, url, who }: Asking, known: { readonly listed?: readonly Listed[] | null; readonly switches?: Switches; readonly patrolPending?: number } = {}): Promise<Frame> {
  const [listed, switches, reviewCounts, pending] = await Promise.all([
    known.listed === undefined ? listedOrNull(env) : known.listed,
    known.switches ?? switchesOf(env),
    orNull("review_counts", () => readReviewCounts(env.CONNECTION_LOG)),
    known.patrolPending ?? orNull("patrol", () => pendingPatrolCount(env.DATA, env.CONNECTION_LOG, now)),
  ]);
  return {
    account: who.kind === "maintainer" ? who.email : undefined,
    host: setting.host, section: sectionOf(url.pathname), readAt: now().toISOString(),
    newFeedback: listed?.filter(l => l.marks.state === "new").length ?? null,
    pendingFeedback: listed?.filter(l => l.marks.state === "pending").length ?? null,
    patrol: { enabled: patrolService !== null, pending },
    cardProofs: cardProofsOf(switches), cardWarning: cardWarning(switches), reviewCounts,
  };
}

/** The feedback of a page of the list, each with what its row shows of what it holds. */
const withGlances = (env: Env, listed: readonly Listed[]): Promise<ListItem[]> => Promise.all(listed.map(async (l) => ({ ...l, glance: await glanceOf(env.CONNECTION_LOG, l.name, OPENING_CHARS) })));

async function feedbackList(env: Env, listed: Listed[] | null, view: View, cursor: FeedbackCursor | null, marked: Marked | null): Promise<ListShown> {
  const filter = view === OVERVIEW ? DEFAULT_FILTER : view;
  const shown = listed === null ? [] : inView(filter, listed);
  const rest = cursor === null ? shown : shown.filter(l => cursor.field === "before" ? l.name < cursor.name : l.name > cursor.name);
  const current = listed === null || rest.length > 0 ? cursor : null;
  const legacy = current?.field === "after";
  const batch = current === null ? shown : rest;
  const onPage = legacy ? batch.slice(-LIST_PAGE) : batch.slice(0, LIST_PAGE);
  const next = batch.length <= LIST_PAGE ? null : { field: legacy ? "after" : "before", name: (legacy ? onPage[0] : onPage.at(-1))!.name } as const;
  const items = listed === null ? null : await orNull("feedback_glances", () => withGlances(env, onPage));
  return { filter, total: shown.length, items, cursor: current, next, marked };
}

const feedbackWorkspace = async (origin: string, body: Promise<string>, status = 200): Promise<Response> => new Response(await body, {
  status,
  headers: { ...workspaceHeaders(origin, "feedback"), ...EVERY_RESPONSE, "Content-Type": "text/html; charset=utf-8" },
});

/** Says to a maintainer what was wrong with what they sent, and the way back. */
const problem = async (asked: Asked, status: number, says: string, back: string): Promise<Response> => page(status, problemPage(await frameOf(asked), says, back));
/** Says that what was sent is not a form of the admin's. */
const notForm = (asked: Asked, back: string): Promise<Response> => problem(asked, 400, "送來的不是管理後台的表單，或太大。", back);

/** What is wrong with the marks that were sent: to the AI the field it is in, to a maintainer a page that says it (`says`; null for what no form of the admin's sends). */
const wrongField = async (asked: Asked, field: string, says: string | null, back: string): Promise<Response> =>
  asked.who.kind === "ai" ? json(400, { error: field }) : says === null ? notForm(asked, back) : problem(asked, 400, says, back);

/** The answers that have no page of their own: to a maintainer a page that says it, in the frame, to the AI a line. */
const refusal = async (asked: Asking, status: 403 | 404 | 500, line: string): Promise<Response> => (asked.who.kind === "ai" ? text(status, line) : page(status, noPage(await frameOf(asked), status)));
const notFound = (asked: Asking): Promise<Response> => refusal(asked, 404, "not found\n");

/** A feedback's marks and when it is deleted, the feedback received at `received`, as the AI reads them (`json`). */
const marksAndDeletion = (received: string, marks: Marks, at: Date): Record<string, unknown> => {
  const d = deletion(received, at);
  return { state: marks.state, issues: marks.issues, replied: marks.replied, deleted_on: new Date(d.at).toISOString().slice(0, 10), days_left: d.daysLeft };
};

/** The form a page sent, or null if it is too large or not a form. */
async function formOf(request: Request, maxBytes = MAX_FORM_BYTES): Promise<URLSearchParams | null> {
  if (!(request.headers.get("Content-Type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return null;
  const declared = request.headers.get("Content-Length");
  if (declared !== null && !(Number(declared) <= maxBytes)) return null;
  const body = await request.text();
  if (new TextEncoder().encode(body).length > maxBytes) return null;
  return new URLSearchParams(body);
}

/** What an address says was just marked, as `markedQuery` writes it; null for none, or for anything else. */
function markedOf(query: URLSearchParams): Marked | null {
  const [state, marked, missing] = [query.get("state"), query.get("marked"), query.get("missing")];
  if (!isState(state) || !/^\d{1,2}$/.test(marked ?? "") || !/^\d{1,2}$/.test(missing ?? "")) return null;
  return { state, marked: Number(marked), missing: Number(missing) };
}
const markedQuery = (m: Marked): Record<string, string> => ({ state: m.state, marked: String(m.marked), missing: String(m.missing) });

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
async function turnSwitch(asked: Asked, turn: Turn): Promise<Response> {
  const { request, env } = asked;
  const back = "/admin/card-proofs";
  const form = await formOf(request);
  if (form === null) return notForm(asked, back);
  const reason = form.get("reason") ?? "";
  if (!isReason(reason)) return problem(asked, 400, reason.trim() === "" ? "要寫理由。" : `理由最多 ${REASON_MOST} 字。`, back);
  const pauseReason = turn === "resume" ? "maintenance" : (form.get("pause_reason") ?? (turn === "pause" ? "maintenance" : null));
  if (!isPauseReason(pauseReason)) return problem(asked, 400, "選一種停止原因。", back);
  const switches = await switchesOf(env);
  const { admin } = switches;
  const show = async (status: number, current: Switches, issue: "stale" | "uncertain" | "unavailable") =>
    page(status, cardProofsPage(await frameOf(asked, { switches: current }), current, issue));
  if (admin === null) return show(503, switches, "unavailable");
  if ((turn === "pause") === admin.paused || (turn === "change_reason" && admin.pauseReason === pauseReason)) {
    if (turn === "change_reason" && !form.has("confirm")) return problem(asked, 409, "停止原因未變更。請確認管理後台的開關狀態。", back);
    return show(409, switches, "stale");
  }

  // Bind the confirmation to the exact content and both switches. This is
  // a comparison, not authorization: both POSTs go through the same checks.
  const change = { turn, reason, pauseReason };
  const snapshot = JSON.stringify({ host: asked.setting.host, change, admin, setting: switches.setting });
  const digest = hexOf(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(snapshot))));
  if (!form.has("confirm")) {
    return page(200, confirmSwitchPage(await frameOf(asked, { switches }), { ...switches, admin }, change, digest));
  }
  if (form.get("confirm") !== digest) return show(409, switches, "stale");
  const turned = await orNull("turn_switch", () => cardProofsSwitchOf(env).turn(turn, reason, pauseReason, admin));
  if (turned === "turned") return seeOther(back + "#status");
  // Even a failed append can leave a public line. Never retry automatically.
  return turned === "unchanged" ? show(409, await switchesOf(env), "stale") : show(503, await switchesOf(env), "uncertain");
}

/** The list of faces, the form that lists one, and the settings beside the list: where the routes of each lead back to. */
const FACES = "/admin/faces";
const LIST_FACE = "/admin/faces/list";
const ARRANGE = "/admin/face-settings";

/** The copy the pages show of the face of the path, or null: no face of the list has the code, or the copy is not in the bucket. */
async function pageCopyOfFace({ env, code }: Asked): Promise<R2ObjectBody | null> {
  const face = (await facesOf(env).now()).faces.find((f) => f.code === code);
  if (face === undefined) return null;
  const key = facePageCopyKey(face.sha256);
  if (face.unlistedAt === null) return env.DATA.get(key);
  return await env.CONNECTION_LOG.get(archivedFaceKey(key)) ?? env.DATA.get(key);
}

/** Room for the fields of the form that lists a face but its picture, and the form's own lines; and the largest body read of it, with the picture. */
const FACE_FIELDS_BYTES = 64 * 1024;
const MAX_FACE_FORM_BYTES = FACE_MOST_BYTES + FACE_FIELDS_BYTES;

/** A field of a form that is text, without the white space around it; "" for none, or for a file. */
const typed = (form: { get(name: string): unknown }, name: string): string => {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
};

/** The first `most` bytes of a request's body, and whether that is all of it: no more is read. */
async function bodyUpTo(request: Request, most: number): Promise<{ bytes: Uint8Array; whole: boolean }> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  let whole = true;
  if (request.body !== null) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const taken = value.subarray(0, most - length);
      chunks.push(taken);
      length += taken.length;
      if (taken.length < value.length) {
        whole = false;
        await reader.cancel().catch(() => {});
        break;
      }
    }
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return { bytes, whole };
}

/** The fields of a multipart form that come before its picture, of the form's first bytes; null if they do not hold them. */
async function fieldsBeforePicture(first: Uint8Array, type: string): Promise<FormData | null> {
  const boundary = /;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(type);
  if (boundary === null) return null;
  const line = `\r\n--${boundary[1] ?? boundary[2]}`;
  // One character for each byte, so that a place in the text is the place in the bytes.
  const at = new TextDecoder("latin1").decode(first).indexOf(`${line}\r\nContent-Disposition: form-data; name="picture"`);
  if (at < 0) return null;
  return formData(new Blob([first.slice(0, at), `${line}--\r\n`]), type);
}

/** A body read as a form of its type, or null if it is not one. */
async function formData(body: BodyInit, type: string): Promise<FormData | null> {
  try {
    return await new Response(body, { headers: { "Content-Type": type } }).formData();
  } catch {
    return null;
  }
}

/** What was typed in the form that lists a face, its picture apart. */
const fieldsOf = (form: FormData): FaceForm => ({
  code: typed(form, "code"),
  name: typed(form, "name"),
  credit: typed(form, "credit"),
  creditUrl: typed(form, "credit_url"),
  ink: typed(form, "ink"),
  shade: typed(form, "shade"),
  licence: typed(form, "licence"),
  series: typed(form, "series"),
  categories: (form.getAll("category") as unknown[]).filter((c): c is string => typeof c === "string"),
});

async function officialFormPage(asked: Asked, status = 200, form?: FaceForm, message?: string): Promise<Response> {
  const [frame, now] = await Promise.all([frameOf(asked), facesOf(asked.env).now()]);
  return new Response(await listFacePage(frame, now, form, message), {
    status,
    headers: { ...workspaceHeaders(asked.url.origin, "face-list"), ...EVERY_RESPONSE, "Content-Type": "text/html; charset=utf-8" },
  });
}

function listingField(why: ListRefusal): string {
  if (why === "code_taken") return "code";
  if (why === "categories" || why === "official_only") return "category";
  if (why === "contrast") return "ink shade picture";
  if (["name", "code", "credit", "credit_url", "ink", "shade", "licence", "series"].includes(why)) return why;
  if (["too_large", "not_png", "size", "format", "transparent", "damaged", "picture_taken"].includes(why)) return "picture";
  return "";
}

/** Check without storing the upload, then compare the confirmation against the rechecked bytes and fields. */
async function listFromForm(asked: Asked): Promise<Response> {
  const { request, env } = asked;
  const type = request.headers.get("Content-Type") ?? "";
  if (!type.toLowerCase().startsWith("multipart/form-data")) return notForm(asked, LIST_FACE);
  const wantsJson = request.headers.get("Accept") === "application/json";
  const refused = (status: number, says: string, form: FaceForm, field = ""): Promise<Response> | Response =>
    wantsJson ? json(status, { message: says, field }) : officialFormPage(asked, status, form, says);
  // Read to the most a form may be and no further, whatever the request says its length is; of one that says it is longer, only what was typed.
  const declared = request.headers.get("Content-Length");
  const tooLong = declared !== null && !(Number(declared) <= MAX_FACE_FORM_BYTES);
  const { bytes, whole } = await bodyUpTo(request, tooLong ? FACE_FIELDS_BYTES : MAX_FACE_FORM_BYTES);
  if (tooLong || !whole) {
    const before = await fieldsBeforePicture(bytes.subarray(0, FACE_FIELDS_BYTES), type);
    return wantsJson ? json(413, { message: listProblem("too_large"), field: "picture" })
      : before === null ? problem(asked, 413, listProblem("too_large"), LIST_FACE) : refused(413, listProblem("too_large"), fieldsOf(before));
  }
  const form = await formData(bytes, type);
  if (form === null) return notForm(asked, LIST_FACE);
  const filled = fieldsOf(form);
  const picture = form.get("picture") as unknown;
  if (picture === null || typeof picture === "string") return refused(400, LISTING_COPY.missingPicture, filled, "picture");
  const { categories, ...fields } = filled;
  const file = new Uint8Array(await (picture as Blob).arrayBuffer());
  const checked = await checkFaceListing(env, { ...fields, designer: OFFICIAL, series: filled.series || null }, categories, file);
  if ("why" in checked) {
    const { why, contrasts } = checked;
    return refused(why === "code_taken" || why === "picture_taken" ? 409 : why === "too_large" ? 413 : 400, listProblem(why, contrasts), filled, listingField(why));
  }
  const { face, sha256 } = checked;
  const confirm = hexOf(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({ face, categories, sha256 })))));
  if (!form.has("confirm")) {
    return json(200, { code: face.code, confirm, preview: officialPreview({ ...face, sha256 }, await facesOf(env).now(), categories) });
  }
  if (form.get("confirm") !== confirm) return refused(409, LISTING_COPY.changed, filled);
  const listing = await publishFaceListing(env, checked, categories, file);
  const back = `${FACES}#face-${face.code}`;
  if (listing.listed) return wantsJson ? json(200, { location: back }) : seeOther(back);
  if (listing.why === "not_written") return wantsJson
    ? json(503, { message: LISTING_COPY.uncertain, code: face.code }) : page(503, unconfirmedFacePage(await frameOf(asked), back));
  return refused(listing.why === "code_taken" || listing.why === "picture_taken" ? 409 : 400, listProblem(listing.why, listing.contrasts), filled, listingField(listing.why));
}

async function clearUnlistedPictureCache(env: Env, code: string): Promise<void> {
  const faces = facesOf(env);
  const face = (await faces.now()).faces.find((item) => item.code === code);
  if (face === undefined || await faces.hasListedPicture(face.sha256)) return;
  const root = publicSiteRoot({ host: proofLogSettingsOf(env).siteHost });
  await Promise.all([
    removeFromLocalCache(new URL(faceThumbnailPath(face.sha256), root).href),
    removeFromLocalCache(new URL(faceSmallPath(face.sha256, face.crop), root).href),
  ]);
}

async function relistView(asked: Asked, status = 200, chosen: string[] = [], message?: string): Promise<Response> {
  const { env, code } = asked;
  const now = await facesOf(env).forAdmin();
  const face = now.faces.find(f => f.code === code);
  const back = `${FACES}#face-${code}`;
  if (!face) return notFound(asked);
  if (now.pending.includes(code)) return page(503, unconfirmedFacePage(await frameOf(asked), back));
  // A banned face is listed again by lifting its ban (`banView`).
  if (isSubmission(face) || face.unlistedAt === null || (await facesOf(env).banOf(code)).banned) return seeOther(back);
  // Its form is drawn by the faces' script (admin-ui/official-listing.tsx).
  return new Response(await relistPage(await frameOf(asked), now, face, chosen, message), {
    status,
    headers: { ...workspaceHeaders(asked.url.origin, "face-relist"), ...EVERY_RESPONSE, "Content-Type": "text/html; charset=utf-8" },
  });
}

async function relistFromForm(asked: Asked): Promise<Response> {
  const { env, code } = asked;
  const path = `${FACES}/${code}/relist`;
  const back = `${FACES}#face-${code}`;
  const form = await formOf(asked.request);
  if (form === null || [...form.keys()].some(key => key !== "category")) return notForm(asked, path);
  // A banned face is listed again only by lifting its ban, with the version its page was read at (`banFromForm`).
  if ((await facesOf(env).banOf(code)).banned) return problem(asked, 409, STALE, back);
  const categories = form.getAll("category");
  const done = await facesOf(env).unban(code, categories);
  if (done === "done") return seeOther(back);
  if (done === "unknown") return notFound(asked);
  if (done === "authorization_required") return problem(asked, 409, AUTHORIZATION_REQUIRED, back);
  if (done === "unchanged") return problem(asked, 409, "這張卡面已經在架上。", back);
  if (done === "not_written") return page(503, unconfirmedFacePage(await frameOf(asked), back));
  if (done === "history_mismatch") return relistView(asked, 409, categories, LISTING_COPY.relistHistory);
  if (done === "picture_not_moved") return relistView(asked, 503, categories, LISTING_COPY.relistPicture);
  if (done === "no_category" || done === "unknown_category" || done === "official_only") {
    return relistView(asked, 400, categories, RELIST_PROBLEMS[done]);
  }
  if (typeof done === "object") return relistView(asked, 409, categories, listProblem(done.why, done.contrasts));
  return problem(asked, 409, "處理狀態已變更，請回卡面清單確認。", back);
}

const STALE = "卡面狀態已變更，請重新核對。";
const PICTURE_NOT_MOVED = "圖檔暫時無法移動。請稍後回到卡面清單確認狀態。";

/** A face's handling and how many cards chose it, for the pages that ask before its offering or ban changes; a response if there is no page to show. */
async function handlingOf(asked: Asked) {
  const { env, code } = asked;
  const [handling, uses] = await Promise.all([facesOf(env).handling(code), orNull("face_uses", () => cardFacesOf(env).uses())]);
  if (handling === null) return notFound(asked);
  if (handling.pending) return page(503, unconfirmedFacePage(await frameOf(asked), `${FACES}#face-${code}`));
  return { handling, cards: chosenCount(uses, code) };
}

/** Whether a face's offering may be changed from the admin: one that is listed, not banned, and whose designer's account is open (#1691). */
const offeringChangeable = (h: FaceHandling): boolean =>
  h.face.unlistedAt === null && (h.offering.state === "offered" || h.offering.by !== "account");

async function offeringView(asked: Asked, status = 200, problemText?: string): Promise<Response> {
  const read = await handlingOf(asked);
  if (read instanceof Response) return read;
  if (!offeringChangeable(read.handling)) return seeOther(`${FACES}#face-${asked.code}`);
  return page(status, offeringPage(await frameOf(asked), read.handling, read.cards, problemText));
}

async function offeringFromForm(asked: Asked): Promise<Response> {
  const { env, code } = asked;
  const handling = await facesOf(env).handling(code);
  if (handling === null) return notFound(asked);
  const form = await formOf(asked.request);
  const back = `${FACES}#face-${code}`;
  if (form === null || [...form.keys()].some((key) => key !== "action" && key !== "version") || form.getAll("version").length !== 1) return notForm(asked, back);
  const action = form.get("action");
  if (action !== "stop" && action !== "resume") return notForm(asked, back);
  if (!offeringChangeable(handling)) return seeOther(back);
  const done = await facesOf(env).changeOffering(code, action, form.get("version")!);
  if (done === "unknown") return notFound(asked);
  if (done === "stale" || done === "unchanged") return offeringView(asked, 409, STALE);
  return seeOther(back);
}

async function banView(asked: Asked, status = 200, problemText?: string, reason?: string): Promise<Response> {
  const read = await handlingOf(asked);
  if (read instanceof Response) return read;
  const { face, ban } = read.handling;
  // A face taken off the list before bans keeps what it had (faces-page.ts, `faceAction`).
  if (face.unlistedAt !== null && ban.banned === null) return seeOther(`${FACES}#face-${asked.code}`);
  const now = await facesOf(asked.env).forAdmin();
  const lost = ban.banned !== null && !now.categories.some((c) => c.faces.includes(face.code));
  const categories = lost ? categoriesFor(now, face.designer) : null;
  return page(status, banPage(await frameOf(asked), read.handling, read.cards, categories, problemText, reason));
}

async function banFromForm(asked: Asked): Promise<Response> {
  const { env, code } = asked;
  if ((await facesOf(env).handling(code)) === null) return notFound(asked);
  const form = await formOf(asked.request);
  const back = `${FACES}#face-${code}`;
  if (form === null || [...form.keys()].some((key) => !["action", "version", "reason", "category"].includes(key)) ||
      ["action", "version", "reason"].some((key) => form.getAll(key).length > 1) || form.getAll("version").length !== 1) return notForm(asked, back);
  const version = form.get("version")!;
  const action = form.get("action");
  if (action === "ban") {
    const reason = form.get("reason");
    const done = await facesOf(env).ban(code, reason, version);
    if (done === "done" || done === "picture_not_moved") await orNull("face_cache_clear", () => clearUnlistedPictureCache(env, code));
    if (done === "done") return seeOther(back);
    if (done === "unknown") return notFound(asked);
    if (done === "bad_reason") return banView(asked, 400, `請填寫給設計師看的原因，最多 ${BAN_REASON_MOST} 字。`, reason ?? "");
    if (done === "stale") return banView(asked, 409, STALE, reason ?? "");
    if (done === "picture_not_moved") return problem(asked, 503, PICTURE_NOT_MOVED, back);
    if (done === "not_written") return page(503, unconfirmedFacePage(await frameOf(asked), back));
    return problem(asked, 409, "這張卡面已經禁止使用。", back);
  }
  if (action !== "unban") return notForm(asked, back);
  const categories = form.getAll("category");
  const done = await facesOf(env).unban(code, categories, version);
  if (done === "done") return seeOther(back);
  if (done === "unknown") return notFound(asked);
  if (done === "stale") return banView(asked, 409, STALE);
  if (done === "unchanged" || done === "authorization_required") return problem(asked, 409, "這張卡面目前沒有禁止使用。", back);
  if (done === "not_written") return page(503, unconfirmedFacePage(await frameOf(asked), back));
  if (done === "history_mismatch") return banView(asked, 409, LISTING_COPY.relistHistory);
  if (done === "picture_not_moved") return banView(asked, 503, LISTING_COPY.relistPicture);
  if (done === "no_category" || done === "unknown_category" || done === "official_only") return banView(asked, 400, RELIST_PROBLEMS[done]);
  if (typeof done === "object") return banView(asked, 409, listProblem(done.why, done.contrasts));
  return banView(asked, 409, STALE);
}

/** The draft keeps a category marked for removal so its final memberships can be checked. */
function validOrders(value: unknown, draft: boolean): value is Order[] {
  if (!Array.isArray(value)) return false;
  const codes = new Set<string>();
  for (const list of value) {
    if (!list || (list.code !== "" && !isCode(list.code)) || codes.has(list.code) ||
        typeof list.name !== "string" || typeof list.description !== "string" || typeof list.topic !== "boolean" ||
        (list.removed !== undefined && (!draft || !list.code || list.removed !== true)) ||
        (!list.code && (list.name !== "" || list.description !== "" || list.topic)) ||
        !Array.isArray(list.faces) || !list.faces.every(isCode) || new Set(list.faces).size !== list.faces.length) return false;
    codes.add(list.code);
  }
  return codes.has("");
}

async function saveArrangement({ request, env, url }: Asked): Promise<Response> {
  if (url.search || request.headers.get("content-type")?.split(";")[0] !== "application/json") return json(400, {});
  const { bytes, whole } = await bodyUpTo(request, 1024 * 1024);
  if (!whole) return json(413, {});
  let input;
  try { input = JSON.parse(new TextDecoder().decode(bytes)); } catch { return json(400, {}); }
  const { base, draft } = input ?? {};
  if (!validOrders(base, false) || !validOrders(draft, true) ||
      !base.every(c => draft.some(list => list.code === c.code))) return json(400, {});
  const result = await facesOf(env).saveArrangement(base, draft);
  if (!result) return json(400, {});
  return json(result.result === "done" ? 200 : result.result === "conflict" ? 409 : 422, result);
}

/** Changes a setting beside the list with what the form sent, and leads to where it is on the page (`at`, arrange-page.ts); or says what is wrong with it if it is not taken. */
async function setFaces(asked: Asked, set: (form: URLSearchParams) => Promise<Setting> | null, at: (form: URLSearchParams) => string): Promise<Response> {
  const form = await formOf(asked.request);
  const setting = form === null ? null : set(form);
  if (form === null || setting === null) return notForm(asked, ARRANGE);
  const done = await setting;
  const back = `${ARRANGE}#${at(form)}`;
  return done === "done" ? seeOther(back) : problem(asked, 400, SETTING_PROBLEMS[done], back);
}
/** The category a form is of, or null for the row. */
const categoryOf = (form: URLSearchParams): string | null => typed(form, "category") || null;
/** Where a category, or the row (null), is on the page, and with `face` where that face is in it; the top of the page for what is no code, which no header is to have in it. */
const placeOf = (category: string | null, face?: string): string => {
  if ((category !== null && !isCode(category)) || (face !== undefined && !isCode(face))) return "";
  return face === undefined ? listId(category) : faceIdIn(category, face);
};

const atCategory = (form: URLSearchParams): string => placeOf(typed(form, "code"));
/** The step of the button that was pressed sent by the form, or null for none. */
const stepOf = (form: URLSearchParams): Step | null => {
  const [before, after] = [typed(form, "before"), typed(form, "after")];
  return before !== "" ? { before } : after !== "" ? { after } : null;
};

/** The public file of display stops, spelled out whole: the deploy build allows exactly these links to the data domains (scripts/deploy-build-checks.ts). */
const STOP_LOGS = { production: "https://data.iamreal.tw/display-stops.jsonl", test: "https://test-data.iamreal.tw/display-stops.jsonl" } as const;
/** Where the pages and the public file of display stops are, on this admin's site. */
function placesOf(env: Env): Places {
  const { kind, siteHost } = proofLogSettingsOf(env);
  return { site: publicSiteRoot({ host: siteHost }), log: STOP_LOGS[kind] };
}

async function stopsPage(asked: Asked, status: number, form: StopForm = {}): Promise<Response> {
  const [frame, stops] = await Promise.all([frameOf(asked), displayStopsOf(asked.env).list()]);
  return page(status, officialStopsPage(frame, stops, placesOf(asked.env), form));
}

/**
 * A form of 公文處置 (display-stops-page.tsx): previews a stop or its lifting, or
 * with the version of the preview and its box ticked, makes it. A form that
 * is turned away is shown again with what was typed.
 */
async function officialStop(asked: Asked, action: "stop" | "resume"): Promise<Response> {
  const posted = await formOf(asked.request);
  const read = posted === null ? null : officialForm(posted, action);
  if (read === null) return stopsPage(asked, 400, { problem: "invalid" });
  const { fields, ask, version, checked, edit } = read;
  if (ask === null) return stopsPage(asked, edit ? 200 : 400, { ...(fields === null ? {} : { fields }), ...(edit ? {} : { problem: "invalid" }) });
  const store = displayStopsOf(asked.env);
  /** The cards to choose among when several match, for the form shown again: the one chosen stays chosen. */
  const choices = async (): Promise<readonly number[] | undefined> => {
    if (ask.action !== "stop" || ask.ordinal === null) return undefined;
    const matching = await store.reviewOfficial({ ...ask, ordinal: null }, null);
    return "ordinals" in matching ? matching.ordinals : undefined;
  };
  const again = (ordinals: readonly number[] | undefined) => ({ ...(fields === null ? {} : { fields }), ...(ordinals === undefined ? {} : { ordinals }) });
  if (edit) return stopsPage(asked, 200, again(await choices()));
  const answer = await store.reviewOfficial(ask, checked ? version : null);
  if (!("review" in answer)) {
    return stopsPage(asked, answer.status, { ...again(answer.problem === "ambiguous" ? answer.ordinals : await choices()), problem: answer.problem });
  }
  const [frame, places] = [await frameOf(asked), placesOf(asked.env)];
  if ("done" in answer) return page(200, officialDonePage(frame, answer.review, places));
  // A stale confirmation, or one whose public line was not written: the preview again, as it is now.
  if ("problem" in answer) return page(answer.status, officialPreviewPage(frame, answer.review, places, fields, answer.problem));
  // A confirmation without its box ticked: the preview again.
  if (version !== null) return page(400, officialPreviewPage(frame, answer.review, places, fields, "unchecked"));
  return page(200, officialPreviewPage(frame, answer.review, places, fields));
}

async function redact(asked: Asked, step: "preview" | "confirm" | "restore"): Promise<Response> {
  const form = await formOf(asked.request, step === "restore" ? 64 * 1024 * 1024 : MAX_FORM_BYTES);
  if (!form) return notForm(asked, REDACTIONS_PATH);
  const log = proofLogOf(asked.env);
  const result = await changeRedaction((...args) => log.changeAccountRedaction(...args), proofLogSettingsOf(asked.env).kind, await frameOf(asked), form, step, await redactionWaiting(asked.env));
  return page(result.status, result.body);
}

/** What a redaction waits on, which the form says (redactions-page.tsx, `Waiting`). */
async function redactionWaiting(env: Env): Promise<Waiting> {
  const log = proofLogOf(env);
  return { missing: await log.missingRedactionRecords(), unmatched: (await log.rebuildStatus())?.unmatchedFiles ?? [], historyBytes: await log.redactionHistoryBytes() };
}

/** What each route of ADMIN_ROUTES (routes.ts) answers: one for each, and no other. */
const ANSWERS: { readonly [K in RouteKey]: (asked: Asked) => Promise<Response> } = {
  "GET /": async () => seeOther("/admin/"),
  "GET /admin/": async (asked) => {
    const { env, url, who } = asked;
    // The list was here before the overview (#931): its filter and its page lead to where it is now. The overview is a page
    // to look at, and the AI is led to the list, which is what it reads.
    const query = new URLSearchParams([...url.searchParams].filter(([name]) => name === "show" || name === "after" || (who.kind === "maintainer" && name === "before")));
    if (who.kind === "ai" || query.size > 0) return seeOther(query.size > 0 ? `/admin/feedback?${query}` : "/admin/feedback");
    const [listed, switches, singleChoiceStops] = await Promise.all([listedOrNull(env), switchesOf(env), singleChoiceStopCount(env)]);
    const open = listed === null ? null : inView(OVERVIEW, listed);
    const [frame, items] = await Promise.all([
      frameOf(asked, { listed, switches }),
      orNull("recent_feedback", () => withGlances(env, open?.slice(0, LIST_PAGE) ?? [])),
    ]);
    return page(200, overviewPage(frame, { open: items === null ? null : open?.length ?? null, items: items ?? [], switches, singleChoiceStops, marked: markedOf(url.searchParams) }, now()));
  },
  "GET /admin/admin.css": async () => answer(200, { "Content-Type": "text/css; charset=utf-8" }, ADMIN_CSS + ADMIN_UTILITIES),
  "GET /admin/accounts": async asked => {
    // Allow bookmarks and links from the studio. Subresources below require same-origin.
    const site = asked.request.headers.get("Sec-Fetch-Site");
    const origin = asked.request.headers.get("Origin");
    if (site === "cross-site" || (origin !== null && origin !== asked.url.origin)) return text(403, "forbidden\n");
    if (asked.url.search) return text(400, "bad request\n");
    const body = await layout("帳號顯示管理", await frameOf(asked),
      html`<div id="accounts"><p>讀取中…</p></div>`,
      html`<link rel="stylesheet" href="/admin/accounts/app.css"><script defer src="/admin/accounts/app.js"></script>`);
    return new Response(body, { headers: { ...workspaceHeaders(asked.url.origin, "accounts"), ...EVERY_RESPONSE, "Content-Type": "text/html; charset=utf-8" } });
  },
  "GET /admin/accounts/app.js": async ({ url }) => url.search ? text(400, "bad request\n") : answer(200, { "Content-Type": "text/javascript; charset=utf-8" }, assets.script),
  "GET /admin/accounts/app.css": async ({ url }) => url.search ? text(400, "bad request\n") : answer(200, { "Content-Type": "text/css; charset=utf-8" }, assets.css),
  "GET /admin/accounts/data": async ({ env, url }) => {
    const query = url.searchParams;
    if (!url.search) {
      const settings = await displayStopsOf(env).ownerSettings();
      return json(200, settings satisfies Row[]);
    }
    const username = lookupName(query.get("username") ?? "");
    if (query.size !== 1 || !isThreadsUsername(username)) return json(400, { error: "invalid_username" });
    // Use the visitor's read, including official stops, without the page cache.
    const { owner, cards } = await pageDataOfProofLog(env).account("threads", username);
    return json(200, { username, setting: owner ?? null, visible: prefixes(cards.map(card => card.scopedId)) } satisfies Account);
  },
  "POST /admin/accounts/data": async ({ request, env, url }) => {
    const bad = () => json(400, { error: "invalid_request" });
    const form = await formOf(request);
    if (url.search || !form) return bad();
    const username = lookupName(form.get("username") ?? "");
    const choice = form.get("choice");
    const phase = form.get("phase");
    const version = form.get("version");
    if (!isThreadsUsername(username) || (choice !== "none" && choice !== "clear" && choice !== "only")) return bad();
    const id = choice === "only" ? proofId((form.get("only") ?? "").trim()) : null;
    if (choice === "only" && id === null) return bad();
    const fields = choice === "only" ? 4 : 3;
    if (phase === "apply") {
      if (form.size !== fields + 2 || !version || !/^[a-f0-9]{64}$/.test(version) || form.get("verified_reply") !== "yes") return bad();
    } else if (phase !== "preview" || form.size !== fields) return bad();
    const result = await displayStopsOf(env).reviewOwner(username, choice === "only" ? { choice, only: id! } : { choice }, version);
    if ("error" in result) return json(404, result);
    const root = publicSiteRoot({ host: proofLogSettingsOf(env).siteHost });
    return json(result.status, {
      ...result.impact, url: root + "threads/@" + username,
      ...(result.at === undefined ? {} : { date: taiwanDate(result.at), saved: taiwanTimeWithZone(new Date(result.at).toISOString()) }),
    } satisfies Review);
  },
  "GET /admin/feedback": async (asked) => {
    const { url, env, who } = asked;
    const filter = viewOf(url.searchParams.get("show"));
    if (filter === null || filter === OVERVIEW) return notFound(asked);
    const after = url.searchParams.get("after");
    if (after !== null && !NAME.test(after)) return notFound(asked);
    // The AI is not given any feedback's text in the list: it reads one feedback at a time (ADR-0041, "交給 AI、回信、開票").
    if (who.kind === "ai") {
      const shown = inView(filter, await listFeedback(env.CONNECTION_LOG), true);
      const rest = after === null ? shown : shown.filter(l => l.name > after);
      const onPage = rest.slice(0, LIST_PAGE);
      const next = rest.length > LIST_PAGE ? viewAddress(filter, onPage.at(-1)!.name) : null;
      return json(200, { show: filter.show, count: shown.length, feedback: onPage.map(l => ({ name: l.name, received: receivedOf(l.name), ...marksAndDeletion(receivedOf(l.name), l.marks, now()) })), next });
    }
    const cursor = feedbackCursor(url.searchParams);
    if (cursor === false) return notFound(asked);
    const listed = await listedOrNull(env);
    const [frame, list] = await Promise.all([frameOf(asked, { listed }), feedbackList(env, listed, filter, cursor, markedOf(url.searchParams))]);
    return feedbackWorkspace(url.origin, listPage(frame, list, now()));
  },
  "GET /admin/feedback/app.js": async ({ url }) => url.search ? text(400, "bad request\n") : answer(200, { "Content-Type": "text/javascript; charset=utf-8" }, feedbackAssets.script),
  "GET /admin/feedback/app.css": async ({ url }) => url.search ? text(400, "bad request\n") : answer(200, { "Content-Type": "text/css; charset=utf-8" }, feedbackAssets.css),
  "POST /admin/feedback/data": async ({ request, url, env }) => {
    const form = await formOf(request);
    const name = form?.get("name") ?? "";
    if (url.search || form?.size !== 2 || form.getAll("name").length !== 1 || !NAME.test(name)) return json(400, { error: "invalid" });
    const state = form.get("state");
    const replied = form.get("replied");
    const issue = form.get("issue")?.trim().replace(/^#/, "");
    const bucket = env.CONNECTION_LOG;
    const change = isState(state) ? (marks: Marks) => ({ ...marks, state })
      : replied === "yes" || replied === "no" ? (marks: Marks) => ({ ...marks, replied: replied === "yes" })
      : issue !== undefined && ISSUE.test(issue) ? (marks: Marks) => {
        const issues = [...new Set([...marks.issues, Number(issue)])].sort((a, b) => a - b);
        return issues.length <= MOST_ISSUES ? { ...marks, issues } : null;
      } : null;
    if (form.get("delete") === "yes") {
      return await deleteFeedback(bucket, name) ? answer(204, {}, null) : json(404, { error: "missing" });
    }
    if (change === null) return json(400, { error: "invalid" });
    const result = await changeMarks(bucket, name, change);
    return result === "saved" ? answer(204, {}, null) : json({ missing: 404, limit: 400, conflict: 409 }[result], { error: result });
  },
  "GET /admin/feedback/{name}": async (asked) => {
    const { env, who, name } = asked;
    if (who.kind === "ai") {
      const f = await readFeedbackOf(env.CONNECTION_LOG, name);
      if (f === null) return notFound(asked);
      // How many screenshots, and not where: the AI reads no picture, in which words can be hidden from who looks at it (ADR-0041).
      return json(200, { name, received: f.received, message: f.message, email: f.email, device: f.device, ...marksAndDeletion(f.received, f.marks, now()), screenshots: f.screenshots.length });
    }
    const view = viewOf(asked.url.searchParams.get("show"));
    if (view === null) return notFound(asked);
    const before = asked.url.searchParams.get("report-before");
    const cursor = feedbackCursor(asked.url.searchParams);
    if ((before !== null && !NAME.test(before)) || cursor === false) return notFound(asked);
    const result = await orNull("feedback_detail", async () => ({ feedback: await readFeedbackOf(env.CONNECTION_LOG, name) }));
    if (result?.feedback === null) return notFound(asked);
    const listed = await listedOrNull(env);
    const [frame, list] = await Promise.all([frameOf(asked, { listed }), feedbackList(env, listed, view, cursor, markedOf(asked.url.searchParams))]);
    if (result === null) return feedbackWorkspace(asked.url.origin, feedbackUnavailablePage(frame, name, view, list, now(), before), 503);
    const f = result.feedback;
    const root = siteRootOf(env);
    const code = root === null ? null : reportedFaceCode(f.message, root);
    let report = null;
    if (root !== null && code !== null) {
      const href = publicFaceAddress(env, code)!;
      const [faces, related, patrol] = await Promise.all([
        orNull("reported_face", () => facesOf(env).now()),
        listed === null ? null : orNull("related_reports", () => relatedReports(env.CONNECTION_LOG, listed, href, { name, message: f.message }, before)),
        orNull("reported_face_patrol", () => readPatrolCases(env.DATA, env.CONNECTION_LOG, now)),
      ]);
      const face = faces === null ? undefined : faces.faces.find((face) => face.code === code) ?? null;
      const patrolCase = patrol === null ? undefined : patrol.some((c) => c.code === code) ? caseAddress(code) : null;
      report = { href, face, related, patrol: patrolCase };
    }
    return feedbackWorkspace(asked.url.origin, feedbackPage(frame, name, f, view, aroundIn(view, listed ?? [], name), list, now(), report, before));
  },
  "GET /admin/feedback/{name}/screenshots/{n}": async (asked) => {
    const shot = await readScreenshot(asked.env.CONNECTION_LOG, asked.name, asked.n);
    if (shot === null) return notFound(asked);
    // The type is one of the two it was taken as, never the object's own; with nosniff (EVERY_RESPONSE) a browser takes it as nothing else.
    return answer(200, { "Content-Type": shot.type }, shot.body);
  },
  "POST /admin/feedback/{name}/state": async (asked) => {
    const { request, env, who, name } = asked;
    let back = `/admin/feedback/${name}`;
    const wrong = (field: string, says: string | null): Promise<Response> => wrongField(asked, field, says, back);
    const form = await formOf(request);
    if (form === null) return wrong("form", null);
    // Where a maintainer is led is the page's to say; to the AI it is nothing.
    const view = who.kind === "ai" ? DEFAULT_FILTER : viewOf(form.get("show"));
    if (view === null) return wrong("show", null);
    back = feedbackAddress(name, view);
    const state = form.get("state");
    if (!isState(state)) return wrong("state", "沒有選狀態。");
    const issues = readIssues(form.get("issues") ?? "");
    if (issues === null) return wrong("issues", "issue 編號只能是數字，用逗號或空白隔開。");
    if (issues.length > MOST_ISSUES) return wrong("issues", `issue 編號最多 ${MOST_ISSUES} 個。`);
    const replied = form.get("replied");
    if (replied !== null && replied !== "yes") return wrong("replied", null);
    const marks: Marks = { state, issues, replied: replied === "yes" };
    if (!(await markFeedback(env.CONNECTION_LOG, name, marks))) return notFound(asked);
    if (who.kind === "ai") return json(200, { name, ...marks });
    return seeOther(back);
  },
  "POST /admin/feedback/state": async (asked) => {
    const { request, env, who } = asked;
    let back = viewAddress(DEFAULT_FILTER);
    const wrong = (field: string, says: string | null): Promise<Response> => wrongField(asked, field, says, back);
    const form = await formOf(request);
    if (form === null) return wrong("form", null);
    const view = who.kind === "ai" ? DEFAULT_FILTER : viewOf(form.get("show"));
    const cursor = who.kind === "ai" ? null : feedbackCursor(form);
    if (view === null || cursor === false) return wrong("show", null);
    back = feedbackListAddress(view, cursor);
    const names = [...new Set(form.getAll("name"))];
    if (names.length === 0) return wrong("name", FEEDBACK_COPY.noneChecked);
    if (names.length > MARKED_AT_ONCE) return wrong("name", `一次最多 ${MARKED_AT_ONCE} 份。`);
    const state = form.get("state");
    if (!isState(state)) return wrong("state", "沒有選狀態。");
    // What is no name at all is not there either, and no key is made of it.
    const done = await Promise.all(names.map(async (name) => NAME.test(name) ? setState(env.CONNECTION_LOG, name, state) : "missing"));
    if (done.some(result => result === "conflict")) return who.kind === "ai" ? json(409, { error: "conflict" }) : problem(asked, 409, FEEDBACK_COPY.bulkConflict, back);
    const marked = names.filter((_, i) => done[i] === "saved");
    const missing = names.filter((_, i) => done[i] === "missing");
    if (who.kind === "ai") return json(200, { state, marked, not_found: missing });
    back = feedbackListAddress(view, cursor, markedQuery({ state, marked: marked.length, missing: missing.length }));
    return request.headers.get("Accept") === "application/json" ? json(200, { back }) : seeOther(back);
  },
  "GET /admin/card-proofs": async (asked) => {
    const switches = await switchesOf(asked.env);
    return page(200, cardProofsPage(await frameOf(asked, { switches }), switches));
  },
  "POST /admin/card-proofs/pause": (asked) => turnSwitch(asked, "pause"),
  "POST /admin/card-proofs/resume": (asked) => turnSwitch(asked, "resume"),
  "POST /admin/card-proofs/change-reason": (asked) => turnSwitch(asked, "change_reason"),
  "GET /admin/redactions": async asked => {
    return page(200, redactionsPage(await frameOf(asked), proofLogSettingsOf(asked.env).kind, await redactionWaiting(asked.env), asked.url.searchParams));
  },
  "POST /admin/redactions/preview": asked => redact(asked, "preview"),
  "POST /admin/redactions/confirm": asked => redact(asked, "confirm"),
  "POST /admin/redactions/restore": asked => redact(asked, "restore"),
  "GET /admin/display-stops": (asked) => stopsPage(asked, 200),
  "POST /admin/display-stops/stop": (asked) => officialStop(asked, "stop"),
  "POST /admin/display-stops/resume": (asked) => officialStop(asked, "resume"),
  "POST /admin/display-stops/reply": async (asked) => {
    const form = await formOf(asked.request);
    if (form === null) return notForm(asked, "/admin/accounts");
    const result = await changeFromReply(asked.env, form);
    // A reply is the account owner's: its setting is in 帳號顯示管理.
    if (result === "changed") return seeOther("/admin/accounts");
    return problem(asked, { invalid: 400, missing: 404, unchanged: 409, not_written: 503 }[result], REPLY_PROBLEMS[result], "/admin/accounts");
  },
  "GET /admin/patrol": async asked => {
    const { env, url } = asked;
    const selected = url.searchParams.get("case");
    const reportBefore = url.searchParams.get("report-before");
    if ((selected !== null && !isFaceCode(selected)) || (reportBefore !== null && !NAME.test(reportBefore))) return notFound(asked);
    const cases = await orNull("patrol", () => patrolQueue(env.DATA, env.CONNECTION_LOG, now));
    const chosen = cases?.find(c => c.code === selected);
    // The feedback that mention the face, read where the feedback are, as the feedback's own page reads them.
    const href = chosen === undefined ? null : publicFaceAddress(env, chosen.code);
    let reports;
    if (href !== null) {
      const listed = await listedOrNull(env);
      const related = listed === null ? null : await orNull("patrol_reports", () => relatedReports(env.CONNECTION_LOG, listed, href, null, reportBefore));
      const all = viewOf("all")!;
      reports = related && {
        matches: related.matches.map(({ name, marks }) => ({ href: feedbackAddress(name, all), label: `${taiwanTimeWithZone(receivedOf(name))} 收到的回饋・${STATE_NAMES[marks.state]}` })),
        before: related.before,
      };
    }
    const frame = await frameOf(asked, cases === null ? {} : { patrolPending: unresolvedCount(cases) });
    const status = cases === null ? 503 : selected !== null && chosen === undefined ? 404 : 200;
    return page(status, patrolPage(frame, { cases, selected, reports, reportBefore }));
  },
  "GET /admin/patrol/image": async asked => {
    const { env, url } = asked;
    const cases = await patrolQueue(env.DATA, env.CONNECTION_LOG, now);
    const item = cases.find(c => c.code === url.searchParams.get("code") && c.version === url.searchParams.get("version"));
    const file = item && await env.DATA.get(faceKey(item.sha256));
    return file ? answer(200, { "Content-Type": "image/png" }, file.body) : notFound(asked);
  },
  "POST /admin/patrol": async asked => {
    const form = await formOf(asked.request);
    const code = form?.get("code");
    const version = form?.get("version");
    const result = form?.get("result");
    if (!code || !isFaceCode(code) || !version || (result !== "dismissed" && result !== "handled")) return notForm(asked, "/admin/patrol");
    const outcome = await resolveConcern(asked.env.DATA, asked.env.CONNECTION_LOG, now, code, version, result);
    return outcome === "saved" ? seeOther(caseAddress(code)) : page(409, staleCasePage(await frameOf(asked), outcome, code));
  },
  "GET /admin/faces": async (asked) => {
    const { env, url } = asked;
    const [frame, grid, uses] = await Promise.all([
      frameOf(asked), orNull("faces", () => facesOf(env).adminGrid()), orNull("face_uses", () => cardFacesOf(env).uses()),
    ]);
    return new Response(await facesPage(frame, grid, uses), {
      status: grid ? 200 : 503,
      headers: { ...workspaceHeaders(url.origin, "faces"), ...EVERY_RESPONSE, "Content-Type": "text/html; charset=utf-8" },
    });
  },
  "GET /admin/faces/app.js": async ({ url }) => url.search ? text(400, "bad request\n") : answer(200, { "Content-Type": "text/javascript; charset=utf-8" }, faceAssets.script),
  "GET /admin/faces/app.css": async ({ url }) => url.search ? text(400, "bad request\n") : answer(200, { "Content-Type": "text/css; charset=utf-8" }, faceAssets.css),
  "GET /admin/faces/history": async ({ env, url }) => {
    const code = url.searchParams.get("code");
    if (url.searchParams.size !== 1 || !isCode(code)) return json(400, {});
    const history = await orNull("face_history", async () => {
      const records = await facesOf(env).adminHistory(code);
      return records ? json(200, historyOf(records)) : json(404, {});
    });
    return history ?? json(503, {});
  },
  "GET /admin/faces/{code}/picture": async (asked) => {
    const copy = await pageCopyOfFace(asked);
    // The copy the Worker made itself when the face was listed (faces.ts, `pageCopyOf`): a PNG of its own writing.
    return copy === null ? notFound(asked) : answer(200, { "Content-Type": "image/png" }, copy.body);
  },
  "GET /admin/faces/{code}/thumbnail": async (asked) => {
    const copy = await pageCopyOfFace(asked);
    if (copy === null) return notFound(asked);
    const res = answer(200, { "Content-Type": "image/png" }, (await thumbnailOf(await readPng(new Uint8Array(await copy.arrayBuffer()), PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT))) as BodyInit);
    res.headers.set("Cache-Control", ADMIN_THUMBNAIL_CACHE);
    return res;
  },
  "GET /admin/faces/list": async asked => {
    if (!asked.url.search) return officialFormPage(asked);
    const code = asked.url.searchParams.get("code");
    if (asked.url.searchParams.size !== 1 || !isCode(code)) return json(400, {});
    const state = await orNull("official_listing_status", () => facesOf(asked.env).officialListingStatus(code));
    return json(state && state !== "unavailable" ? 200 : 503, { state });
  },
  "POST /admin/faces/list": listFromForm,
  "GET /admin/faces/{code}/offering": (asked) => offeringView(asked),
  "POST /admin/faces/{code}/offering": offeringFromForm,
  "GET /admin/faces/{code}/ban": (asked) => banView(asked),
  "POST /admin/faces/{code}/ban": banFromForm,
  "GET /admin/faces/{code}/relist": relistView,
  "POST /admin/faces/{code}/relist": relistFromForm,
  "GET /admin/face-settings": async (asked) => {
    return new Response(await arrangePage(await frameOf(asked)), {
      headers: { ...workspaceHeaders(asked.url.origin, "face-settings"), ...EVERY_RESPONSE, "Content-Type": "text/html; charset=utf-8" },
    });
  },
  "GET /admin/face-settings/app.js": async ({ url }) => url.search ? text(400, "bad request\n") : answer(200, { "Content-Type": "text/javascript; charset=utf-8" }, arrangementAssets.script),
  "GET /admin/face-settings/app.css": async ({ url }) => url.search ? text(400, "bad request\n") : answer(200, { "Content-Type": "text/css; charset=utf-8" }, arrangementAssets.css),
  "GET /admin/face-settings/data": async ({ url, env }) => url.search ? json(400, {}) : json(200, await facesOf(env).arrangement()),
  "POST /admin/face-settings/data": saveArrangement,
  "POST /admin/face-settings/category/submissions": async (asked) => {
    const form = await formOf(asked.request);
    const open = form?.get("open");
    if (form === null || form.getAll("code").length !== 1 || form.getAll("open").length !== 1 || (open !== "yes" && open !== "no")) return json(400, { result: "form" });
    const done = await facesOf(asked.env).setSubmissions(typed(form, "code"), open === "yes");
    // A category that is not there and one that may not be a topic (#1497) are refused alike.
    return done === "done" ? json(200, { result: "done", topic: open === "yes" }) : json(400, { result: done });
  },
  "POST /admin/face-settings/faces/add": (asked) =>
    setFaces(
      asked,
      (form) => facesOf(asked.env).addFaces(categoryOf(form), [...new Set(form.getAll("face"))]),
      (form) => placeOf(categoryOf(form)),
    ),
  "POST /admin/face-settings/faces/move": (asked) =>
    setFaces(
      asked,
      (form) => {
        const step = stepOf(form);
        return step !== null ? facesOf(asked.env).moveFace(categoryOf(form), typed(form, "face"), step) : null;
      },
      (form) => placeOf(categoryOf(form), typed(form, "face")),
    ),
  "POST /admin/face-settings/faces/drop": (asked) =>
    setFaces(
      asked,
      (form) => facesOf(asked.env).dropFace(categoryOf(form), typed(form, "face")),
      (form) => placeOf(categoryOf(form)),
    ),
  "POST /admin/face-settings/series": async (asked) => {
    const form = await formOf(asked.request);
    if (form === null || form.getAll("code").length !== 1 || form.getAll("name").length !== 1) return json(400, { result: "form" });
    const code = typed(form, "code");
    const name = typed(form, "name");
    // The admin makes and names the series, all of them the official faces' (#1697).
    const made = code === "" ? await facesOf(asked.env).makeSeries(OFFICIAL, name) : await facesOf(asked.env).nameSeries(code, name);
    if (made.made) return json(200, { result: "done", series: made.series });
    return json(made.why === "not_written" ? 503 : made.why === "unknown" ? 404 : 400, { result: made.why });
  },
  "POST /admin/face-settings/default": async (asked) => {
    const form = await formOf(asked.request);
    if (form === null || form.getAll("face").length !== 1) return json(400, { result: "form" });
    // The face the Worker draws is chosen as any other: nothing chosen is no choice.
    const face = typed(form, "face") || null;
    const done = await facesOf(asked.env).setDefault(face);
    return done === "done" ? json(200, { result: "done", defaultFace: face }) : json(400, { result: done });
  },
};

/** What a part of a route's path in braces may be: a feedback's name (NAME), a screenshot's number, a face's code. */
const PLACEHOLDERS: ReadonlyMap<string, (part: string) => boolean> = new Map([
  ["{name}", (p: string) => NAME.test(p)],
  ["{n}", (p: string) => /^[1-9]$/.test(p) && Number(p) <= SCREENSHOTS_MOST],
  ["{code}", (p: string) => isCode(p)],
]);

/** The route of a method and a path, with the name and the number in it, or null: the path's parts between slashes are the route's, one by one, or what a placeholder may be. */
function routeOf(method: string, pathname: string): { route: AdminRoute; name: string; n: number; code: string } | null {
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
    if (matches) return { route, name: found["{name}"] ?? "", n: Number(found["{n}"] ?? 0), code: found["{code}"] ?? "" };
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
  const asking = { request, url, env, setting, who };
  if (found === null) return notFound(asking);
  // Every route is a maintainer's (routes.ts): whom this refuses is the AI.
  if (!found.route.who.includes(who.kind)) return text(403, "forbidden\n");
  if ((found.route.changes || found.route.sameOrigin) && !fromThisSite(request, who)) return refusal(asking, 403, "forbidden\n");
  try {
    return await ANSWERS[`${found.route.method} ${found.route.path}` as RouteKey]({ ...asking, name: found.name, n: found.n, code: found.code });
  } catch (e) {
    console.error(JSON.stringify({ event: "internal_error", page: "admin", where: "route", error: e instanceof Error ? e.name : "unknown" }));
    return refusal(asking, 500, "internal error\n");
  }
}

/** What every other domain answers for an admin's path (`isAdminPath`). */
export const notOnThisDomain = (): Response => new Response("not found\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...EVERY_RESPONSE } });
