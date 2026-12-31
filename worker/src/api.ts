// The API under /api/ (docs/api/card-proof.md): challenges, card-state,
// records, card-face, config and counts; the
// list of faces, a preview of a card with another face and what a card page
// says now (#726); and feedback (docs/api/feedback.md).
//
// Every answer has an `X-Request-Id` and sets no cookie and no CORS header.
// An answer is JSON, but for a count's, which has no body, and a preview's,
// which is a PNG. Every answer is `Cache-Control: no-store` and so has a
// request ID of its own, but for the list of faces when it is answered:
// that is the same for everyone and a cache may keep it, and with it its
// request ID, which nobody reports, as nothing goes wrong in it. The back end keeps a
// connection log of one kind of request and no other (ADR-0022): a
// submission of a record that the proof log's object counted, written by
// connection-log.ts with the IP address it came from, kept 31 days. For
// any other request nothing is written. When the back end itself fails it
// writes one line, with the request ID, the endpoint and where it failed,
// to the live log, which is not kept. That line holds nothing that came in
// the request and nothing of the error's own text, which could quote it.
//
// Every endpoint reads the environment's settings first (settings.ts): with
// a `PROOF_LOG_KIND` that names no proof log, none of them answers anything but
// `500`.
import { ISSUERS, now } from "#target";
import { hexOf } from "iamreal-protocol/bytes.ts";
import { type Day, formatDay, taiwanDay } from "iamreal-protocol/date.ts";
import { EMPTY_REDACTIONS, EMPTY_FINGERPRINT } from "iamreal-protocol/record.ts";
import { EMPTY_SLOT, MAX_SWITCHES } from "iamreal-protocol/record-rules.ts";
import { lookupScope, scopeOf } from "iamreal-protocol/scope.ts";
import { parseScopedId, readShortIdInUrl } from "iamreal-protocol/scoped-id.ts";
import { readCountText } from "iamreal-protocol/counts.ts";
import { POLITICS_CATEGORY } from "iamreal-protocol/face-categories.ts";
import { cardFacesOf, facesOfCards, withPicture } from "./card-faces.ts";
import { cardProofsSwitchOf } from "./card-proofs-switch.ts";
import { type CountedSubmission, entryOf, writeEntry } from "./connection-log.ts";
import { countsOf, countsPerMinuteOf } from "./counts.ts";
import { facesOf, isOfferedFace, isSelectableFace } from "./faces.ts";
import { type Feedback, MAX_FEEDBACK_BYTES, MAX_FEEDBACK_FORM_BYTES, type Screenshot, dayIsFull, feedbackFile, feedbackKeyOf, feedbackName, feedbackPerDayOf, readFeedback, readFeedbackForm, receivedAt, screenshotKeyOf } from "./feedback.ts";
import type { IssuerName } from "./issuers.ts";
import { parseJson, readStrings } from "./json.ts";
import { RETRY_AFTER_SECONDS, type RateClass, withinLimit, withinStarts } from "./rate-limit.ts";
import { isOverloaded } from "./overloaded.ts";
import { takesCircuit } from "./record-circuits.ts";
import { recordVerifies } from "./record-proof.ts";
import { type AcceptAnswer, CRL_MAX_AGE_DAYS, type FaceChoice, OTHER_SCHEMA, VIEWS_BEHIND, type RecordRefusal, type SubmissionRefusal, proofLogOf } from "./proof-log.ts";
import { type CardsOfShortId, pageDataOfProofLog } from "./page-data.ts";
import { MISSING_ORDINAL } from "./views.ts";
import { eligibleForFace, type FaceAvailability, type Face, NEW_LISTINGS, POPULAR, byNumber, faceThumbnailPath, isServerCategory, isThreadsUsername } from "./face-list.ts";
import { OFFICIAL } from "./generated-id.ts";
import { cardImagePng, cardImageVersion } from "./pages/card-image.ts";
import { isPicture } from "./pages/proof-card.ts";
import { cardImageOf, currentHidden, currentRedacted, visibleAccount } from "./pages/proof.ts";
import { type PauseReason, proofLogSettingsOf } from "./settings.ts";
import { type SlotJson, slotToJson } from "./slot-json.ts";
import { readSubmission } from "./submission.ts";
import { elapsedMs, submitTimingEnabled, type VerificationTiming } from "./submit-timing.ts";
import { VerifiersBusy, type WarmableVerifier } from "./verify.ts";
import { submitBand } from "./verifier-stats-data.ts";
import { verifierStatsOf } from "./verifier-stats.ts";

/** The default request body limit in bytes. A longer body is `malformed`. */
export const MAX_BODY_BYTES = 64 * 1024;

/** A record request has room for the base64 proof and its other fields. */
const MAX_RECORD_BODY_BYTES = 163_840;

/** The largest count read, in bytes: the longest the table allows is under a third of it. */
export const MAX_COUNT_BYTES = 2048;

/** What an endpoint answers: a status and a JSON body, or with `undefined` no body. */
interface Reply {
  readonly status: number;
  /** JSON, or with `image` a PNG. */
  readonly body: unknown;
  readonly allow?: string;
  /** `Retry-After`, in seconds: with a `429`. */
  readonly retryAfter?: number;
  /** `Cache-Control`, when it is not `no-store`. */
  readonly cache?: string;
  /** The body is these bytes, a PNG, and not JSON. */
  readonly image?: Uint8Array;
}

/**
 * What an endpoint leaves for `api` beside its answer, also when it throws:
 * the submission of a record the proof log's object counted, if the request
 * was one. Only those requests get an entry of the connection log.
 */
interface Notes {
  later(work: Promise<unknown>): void;
  counted?: CountedSubmission;
  timing?: {
    readonly day: Day;
    readonly started: number;
    readonly verification: VerificationTiming;
    issuer?: IssuerName;
    beforeVerifyMs?: number;
    acceptMs?: number;
    proofLogIsolate?: string;
  };
  /**
   * Called by `postRecord` the moment the object counted the submission.
   * From then on the request is kept alive until its entry is written, also
   * if the client goes away before the answer.
   */
  count(submission: CountedSubmission): void;
}

const ok = (body: unknown): Reply => ({ status: 200, body });
const fail = (status: number, code: string): Reply => ({ status, body: { error: code } });
const MALFORMED = fail(400, "malformed");

/**
 * The status of each code the proof log's object refuses a challenge or a
 * record with (docs/api/card-proof.md). `503` when nothing is wrong with
 * the request and the back end cannot take it for now: `paused`, no card
 * proof at all; `crl_stale`, none of the record's issuer key, whose newest
 * CRL is too old, while the other issuer key's are taken as ever. `400`
 * otherwise.
 */
const REFUSAL_STATUS: Readonly<Record<SubmissionRefusal | RecordRefusal, number>> = {
  paused: 503,
  challenge_unknown: 400,
  challenge_used: 400,
  challenge_attempts: 400,
  crl_stale: 503,
  root: 400,
  date_order: 400,
  empty: 400,
  switch_limit: 400,
  daily_limit: 400,
  account_redacted: 400,
};

const refuse = (code: SubmissionRefusal | RecordRefusal): Reply => fail(REFUSAL_STATUS[code], code);

/**
 * Where the back end failed, as the one line about it says (`where`):
 *
 *   settings   the settings are not right: `PROOF_LOG_KIND` names no proof log, or
 *              does not fit `PROOF_LOG_OBJECT_NAME` (settings.ts)
 *   schema     the tables of the proof log's object were made by another
 *              SCHEMA_VERSION than this build's (proof-log.ts)
 *   proof log     anything else in the proof log's object, a stored state that is
 *              broken among it
 *   verifier   the proof verifier could not run (verify.ts): no verdict on
 *              the proof, and nothing is written
 *   feedback   the bucket that is not public could not be listed or
 *              written for a feedback (feedback.ts), or its setting is not
 *              a number
 *   card_proofs_switch  the object of the admin's switch that stops taking
 *              card proofs could not be asked (card-proofs-switch.ts)
 *   faces      the list of faces' object could not be asked (whether a
 *              face a card chooses is listed, or for a
 *              face, the list or a card's face) or the picture of a face
 *              could not be read (card-faces.ts, faces.ts)
 *   handler    anywhere else
 */
type Where = "settings" | "schema" | "proof_log" | "verifier" | "feedback" | "card_proofs_switch" | "faces" | "handler";

/** A failure of the back end itself. */
class Internal extends Error {
  readonly where: Where;
  constructor(where: Where, cause: unknown) {
    super(where, { cause });
    this.where = where;
  }
}

/** Reads the settings; a failure is `settings`. */
function settings(env: Env): ReturnType<typeof proofLogSettingsOf> {
  try {
    return proofLogSettingsOf(env);
  } catch (e) {
    throw new Internal("settings", e);
  }
}

/** An incident takes precedence. A stop by setting still applies when the admin switch cannot be read. */
async function cardProofPauseReason(env: Env, setting: PauseReason | null): Promise<PauseReason | "unknown" | null> {
  if (setting === "proof_untrusted") return setting;
  try {
    return (await cardProofsSwitchOf(env).pauseReason()) ?? setting;
  } catch (e) {
    if (setting !== null) return "unknown";
    throw new Internal("card_proofs_switch", e);
  }
}

function refusePaused(reason: PauseReason | "unknown"): Reply {
  return reason === "proof_untrusted" ? { status: REFUSAL_STATUS.paused, body: { error: "paused", pause_reason: reason } } : refuse("paused");
}

/** Asks the proof log's object; a failure is `proof_log`, or `schema` when the object says its tables are of another version. */
async function askProofLog<T>(run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    throw new Internal(e instanceof Error && e.message === OTHER_SCHEMA ? "schema" : "proof_log", e);
  }
}

/**
 * The request's body as text, or why it is not read: `too_long` if it is
 * longer than `most` bytes, `not_utf8` if it is not UTF-8. No more than the
 * limit is kept (`readBodyBytes`).
 */
async function readBodyText(request: Request, most: number): Promise<{ readonly text: string } | { readonly error: "too_long" | "not_utf8" }> {
  const bytes = await readBodyBytes(request, most);
  if (bytes === null) return { error: "too_long" };
  try {
    // A byte order mark is not dropped, so a body that starts with one is not JSON.
    return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) };
  } catch {
    return { error: "not_utf8" };
  }
}

/** The request's body, or null if it is longer than `most` bytes. No more than the limit is kept. */
async function readBodyBytes(request: Request, most: number): Promise<Uint8Array | null> {
  if (request.body === null) return new Uint8Array(0);
  const reader = request.body.getReader();
  const bytes = new Uint8Array(most);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > most) {
      await reader.cancel();
      return null;
    }
    bytes.set(value, length);
    length += value.length;
  }
  return bytes.subarray(0, length);
}

/**
 * The request's body as text, or null if it is longer than `most` bytes or
 * not UTF-8 (`readBodyText`).
 */
async function readBody(request: Request, most: number = MAX_BODY_BYTES): Promise<string | null> {
  const read = await readBodyText(request, most);
  return "text" in read ? read.text : null;
}

/** `POST /api/v1/challenges`: the proof log's object issues and stores it. The body is not read. */
async function postChallenge(_request: Request, env: Env, parts: ApiParts, notes: Notes): Promise<Reply> {
  // The maintainer stopped taking card proofs: no challenge, and the object is not asked.
  const reason = await cardProofPauseReason(env, settings(env).cardProofsPauseReason);
  if (reason !== null) return refusePaused(reason);
  const issued = await askProofLog(() => proofLogOf(env).issueChallenge());
  if (issued.challenge === null) return refuse("paused");
  notes.later(warmVerifiers(env, parts.verifier, issued.challenge));
  return ok({ challenge: issued.challenge });
}

async function warmVerifiers(env: Env, verifier: WarmableVerifier, challenge: string): Promise<void> {
  try {
    // In the Worker each challenge has an object of its own to make ready. The containers are the same for all: once a minute is enough.
    if (env.PROOF_VERIFIER === "worker" || await env.STARTS.getByName("verifier-warmup").takeWarmup()) await verifier.warm(challenge);
  } catch {
    // If the limit is unavailable, skip warming. Verification can always start on demand.
  }
}

/**
 * `POST /api/v1/records`: one card proof, the card's whole list of accounts.
 * The checks run in the order of docs/api/card-proof.md, and the first that
 * fails gives the error. Between the Worker and the proof log's object:
 *
 *   1. here: the request is read and every field's format checked
 *      (`malformed`, `scope`, `platform`). A submission that ends here does
 *      not count, and the object is not asked;
 *   2. the object: the challenge (`challenge_unknown`, `challenge_used`,
 *      `challenge_attempts`); this submission is counted;
 *   3. here: new records may use the circuit (record-circuits.ts) and the
 *      record verifies (both `proof`), outside the object, so that a
 *      proof being verified does not hold up the proof log;
 *   4. the object: the challenge again, the back end's rule on `smt_root`
 *      (`crl_stale`, `root`), the record rules; then the record is written.
 *
 * A verifier that could not run gives no verdict: the answer is `500`, or
 * `503` `busy` if none was ready in time, and the object is not asked to
 * write anything.
 *
 * From step 2 on, once the object counted the submission, it is one the
 * connection log keeps (`notes.counted`), however it ends: the challenge is
 * one the back end issued, and a challenge is counted five times at most,
 * so how many entries there are is not up to whoever sends requests.
 */
async function postRecord(request: Request, env: Env, parts: ApiParts, notes: Notes): Promise<Reply> {
  const { kind, cardProofsPauseReason } = settings(env);
  const text = await readBody(request, MAX_RECORD_BODY_BYTES);
  if (text === null) return MALFORMED;
  const submission = readSubmission(kind, text);
  if (typeof submission === "string") return fail(400, submission);
  // The device ID stays here: what goes on to the object and into the record is `fields` alone.
  const { fields, deviceId } = submission;
  // The maintainer stopped taking card proofs: before the object, as its own `paused` is, so the submission does not count.
  const reason = await cardProofPauseReason(env, cardProofsPauseReason);
  if (reason !== null) return refusePaused(reason);

  const proofLog = proofLogOf(env);
  const begun = await askProofLog(() => proofLog.beginSubmission(fields.challenge));
  if (begun !== "ok") return refuse(begun);
  notes.count({ deviceId, body: text });

  const timing = notes.timing;
  const { issuer } = fields;
  if (timing !== undefined && (issuer === "G2" || issuer === "G3")) {
    timing.issuer = issuer;
    if (timing.verification.detailed) timing.beforeVerifyMs = elapsedMs(timing.started);
    // Asked now, and not waited for: if the verifier or the write fails, the object may be in a new isolate afterwards.
    if (timing.verification.detailed && env.PROOF_VERIFIER === "worker") {
      void proofLog.isolate().then((name) => { timing.proofLogIsolate = name; }, () => {});
    }
  }
  let verifies: boolean;
  try {
    verifies = takesCircuit(kind, fields.circuit, fields.challenge) && await recordVerifies(fields, ISSUERS, parts.verifier, timing?.verification);
  } catch (e) {
    if (e instanceof VerifiersBusy) return { ...fail(503, "busy"), retryAfter: RETRY_AFTER_SECONDS };
    throw new Internal("verifier", e);
  }
  if (!verifies) return fail(400, "proof");

  const acceptStarted = timing?.verification.detailed ? performance.now() : 0;
  let answer: AcceptAnswer;
  try {
    answer = await askProofLog<AcceptAnswer>(() => proofLog.accept(fields));
  } finally {
    if (timing?.verification.detailed) timing.acceptMs = elapsedMs(acceptStarted);
  }
  if (answer.outcome === "refused") return refuse(answer.code);
  const { seq, recordHash, ordinal, kinds, page, facePermit, facePermitExpires } = answer.record;
  // The record is written: its answer is a `201` whatever comes of the version, which is then none (the device
  // suggests the card's page without `?v=`), and one line says so.
  let version: string | null = null;
  try {
    version = page === null ? null : await previewVersion(env, page);
  } catch (e) {
    const cause = e instanceof Internal ? e.cause : e;
    console.error(JSON.stringify({ event: "card_image_version_unknown", error: cause instanceof Error ? cause.name : "unknown" }));
  }
  return {
    status: 201,
    body: { seq, record_hash: recordHash, ordinal, card_image_version: version, kinds: kinds.map(({ accountCards, ...row }) => ({ ...row, account_cards: accountCards })), face_permit: facePermit, face_permit_expires: facePermitExpires },
  };
}

/**
 * The version in the address of the link preview of the page of a short ID,
 * as the page computes it (visitor.ts), drawn with the face each card is
 * drawn with: for the link the device suggests for sharing
 * (spec/records-response.md). Null when the page has no image of its own.
 * Asking for the faces fails as `faces`.
 */
async function previewVersion(env: Env, page: CardsOfShortId): Promise<string | null> {
  const faces = await askFaces(() => facesOfCards(cardFacesOf(env), page.cards));
  const image = cardImageOf(page, faces);
  return image === null ? null : cardImageVersion(image);
}

/**
 * `POST /api/v1/card-face`: chooses a face of the list for a card, with the
 * permit its last card proof gave (#900, 許可; docs/api/card-proof.md).
 * The request is read as `card-state` reads its own, with two keys more, or
 * with those two keys alone (a signed permit says which card;
 * face-permits.ts); the face is looked up in the list, then the proof log's
 * object checks the permit and writes the choice (proof-log.ts,
 * `chooseFace`). The answer is the version of the card page's link preview
 * with the face. Nothing of the proof log changes, and nothing is kept of
 * the request: it is no submission, and has no entry in the connection log.
 * No line the back end writes has the permit: a failure's line holds
 * nothing of the request (`Internal`).
 */
async function postCardFace(request: Request, env: Env): Promise<Reply> {
  const { kind } = settings(env);
  const text = await readBody(request);
  if (text === null) return MALFORMED;
  const named = readStrings(text, ["scope_string", "scoped_id", "face_permit", "face"]);
  const fields = named ?? readStrings(text, ["face_permit", "face"]);
  if (fields === null) return MALFORMED;
  if (named !== null && (!lookupScope(kind, named.scope_string) || parseScopedId(named.scoped_id) === null)) return MALFORMED;
  const card = named === null ? null : { scopeString: named.scope_string, scopedId: named.scoped_id };
  const availability = await askFaces<FaceAvailability>(() => facesOf(env).choosable(fields.face));
  const choice = await askProofLog<FaceChoice>(() => proofLogOf(env).chooseFace(card, fields.face_permit, fields.face, availability));
  if (!choice.chosen) return fail(400, choice.why);
  return ok({ card_image_version: await previewVersion(env, choice.page) });
}

/**
 * `POST /api/v1/card-state`: the state of one card on every platform of the
 * proof log's table, as the rules left it, and the back end's count and
 * limit of its records of a date. Facts, not conclusions. The keys are
 * in the order of docs/api/card-proof.md.
 */
async function postCardState(request: Request, env: Env): Promise<Reply> {
  const { kind, platforms: table, dailyLimit } = settings(env);
  const text = await readBody(request);
  if (text === null) return MALFORMED;
  const fields = readStrings(text, ["scope_string", "scoped_id"]);
  if (fields === null) return MALFORMED;
  // A scope this proof log does not accept is not in the format of scope_string.
  if (!lookupScope(kind, fields.scope_string)) return MALFORMED;
  if (parseScopedId(fields.scoped_id) === null) return MALFORMED;

  const { card, proofsOnLastDate, count } = await askProofLog(() => proofLogOf(env).cardState(fields.scope_string, fields.scoped_id));
  const platforms: Record<string, SlotJson> = {};
  // A platform the stored state has no slot for is a slot never used.
  for (const { platform } of table) platforms[platform] = slotToJson(card?.slots.get(platform) ?? EMPTY_SLOT);
  return ok({
    last_card_proof: card === null || card.lastCardProof === null ? null : formatDay(card.lastCardProof),
    proofs_on_last_date: proofsOnLastDate,
    daily_limit: dailyLimit,
    platforms,
    count,
  });
}

/**
 * `GET /api/v1/config`: whether card proofs are paused and why, when known,
 * the CRL age bound, the platform table of this proof log, in ascending
 * order of platform ID, and the minimum app version (src/min-app.ts). The Worker answers without asking the
 * proof log's object.
 */
async function getConfig(_request: Request, env: Env): Promise<Reply> {
  const { platforms, minApp, cardProofsPauseReason: setting } = settings(env);
  const reason = await cardProofPauseReason(env, setting);
  return ok({
    paused: reason !== null,
    ...(reason === null || reason === "unknown" ? {} : { pause_reason: reason }),
    crl_max_age_days: CRL_MAX_AGE_DAYS,
    platforms: platforms.map((p) => ({ platform: p.platform, display_name: p.displayName, username_format: p.format.text })),
    min_app: { android: { build: minApp.android.build, from: minApp.android.from }, ios: { build: minApp.ios.build, from: minApp.ios.from } },
  });
}

/**
 * `GET /api/v1/fingerprint`: the last line the proof log's object wrote to
 * the fingerprint file, its date, count and proof log fingerprint (ADR-0021); for a proof log never published, no date, no record and the
 * proof log fingerprint of the empty proof log.
 */
async function getFingerprint(_request: Request, env: Env): Promise<Reply> {
  settings(env);
  const line = await askProofLog(() => proofLogOf(env).lastPublished());
  if (line === null) return ok({ date: null, count: 0, fingerprint: EMPTY_FINGERPRINT });
  return ok({
    date: formatDay(line.date), count: line.count, fingerprint: line.fingerprint,
    redactions: line.redactions ?? EMPTY_REDACTIONS.redactions,
    redactions_hash: line.redactions_hash ?? EMPTY_REDACTIONS.redactions_hash,
  });
}

/**
 * `GET /api/v1/rebuild`: what the proof log's object knows of the last rebuild
 * from the proof log it began (src/rebuild.ts): its name, whether it is
 * running, was put in place or was refused, how many records it has applied,
 * and why it was refused. Every field null, and no record, for an object that
 * never began one. It is how the maintainer follows a rebuild: the Worker has no
 * entry of the maintainer's own.
 */
async function getRebuild(_request: Request, env: Env): Promise<Reply> {
  settings(env);
  const rebuild = await askProofLog(() => proofLogOf(env).rebuildStatus());
  return ok(rebuild === null ? { name: null, status: null, records: 0, reason: null } : { name: rebuild.token, status: rebuild.status, records: rebuild.records, reason: rebuild.reason, ...(rebuild.unmatchedFiles && { unmatched_files: rebuild.unmatchedFiles }) });
}

/**
 * `POST /api/v1/counts`: one count (spec/counts.md; ADR-0032, ADR-0039). A
 * count the table takes goes to the counts' object (counts.ts), as the
 * reader rebuilt it from the table and with nothing of the request; any
 * other is dropped whole. The answer is the same either way, and has no
 * body: a client does not look at it. The proof log's object is not asked,
 * and nothing is written to the connection log. If the counts' object
 * cannot be asked, the count is lost and the live log gets one line with
 * nothing of the count: a count never fails anything.
 */
async function postCount(request: Request, env: Env): Promise<Reply> {
  settings(env);
  const perMinute = countsPerMinuteOf(env);
  const text = await readBody(request, MAX_COUNT_BYTES);
  const count = text === null ? null : readCountText(text);
  if (count !== null) {
    try {
      await countsOf(env).add(count, perMinute);
    } catch (e) {
      console.error(JSON.stringify({ event: "count_not_kept", error: e instanceof Error ? e.name : "unknown" }));
    }
  }
  return { status: 204, body: undefined };
}

/**
 * A feedback's request, read and checked whole (docs/api/feedback.md): a
 * body of `multipart/form-data` is a form of a feedback and its screenshots
 * (feedback.ts, `readFeedbackForm`); any other is the feedback's JSON alone,
 * as it was before there were screenshots. A body over the limit of its kind
 * is too large, whatever it holds.
 */
async function readFeedbackRequest(request: Request): Promise<{ feedback: Feedback; screenshots: readonly Screenshot[] } | "malformed" | "too_large"> {
  const contentType = request.headers.get("Content-Type") ?? "";
  if (/^multipart\/form-data\s*;/i.test(contentType)) {
    const body = await readBodyBytes(request, MAX_FEEDBACK_FORM_BYTES);
    return body === null ? "too_large" : readFeedbackForm(body, contentType);
  }
  const read = await readBodyText(request, MAX_FEEDBACK_BYTES);
  if (!("text" in read)) return read.error === "too_long" ? "too_large" : "malformed";
  const feedback = readFeedback(read.text);
  return typeof feedback === "string" ? feedback : { feedback, screenshots: [] };
}

/**
 * `POST /api/v1/feedback`: one feedback (feedback.ts; ADR-0041), its JSON
 * alone, or a form of it and its screenshots (`multipart/form-data`). Read
 * and checked first, the whole of it, then the day's cap, then written: the
 * feedback, and then its screenshots, one object each. A screenshot is never
 * there without its feedback, which the hourly schedule would delete as
 * left over (admin/feedback-store.ts, `clearLeftOver`); if one cannot be
 * written, the feedback is deleted again with what was written of them, and
 * the answer is `500`. If the bucket takes no deletion either, the feedback
 * stays with fewer screenshots, and its sender, told it was not kept, may
 * send it again.
 * The answer says received or not and why, and nothing of what was sent.
 * The IP address is used for the per-IP limit, before this runs, and for
 * nothing else; the request is not in the connection log. A bucket that
 * cannot be listed or written is `500`, and the one line about it has
 * nothing of the feedback.
 */
async function postFeedback(request: Request, env: Env): Promise<Reply> {
  settings(env);
  let perDay: number;
  try {
    perDay = feedbackPerDayOf(env);
  } catch (e) {
    throw new Internal("feedback", e);
  }
  const read = await readFeedbackRequest(request);
  if (read === "too_large") return fail(413, "too_large");
  if (read === "malformed") return MALFORMED;
  const { feedback, screenshots } = read;
  const received = receivedAt(now());
  const name = feedbackName(received);
  try {
    if (await dayIsFull(env.CONNECTION_LOG, received.slice(0, 10), perDay)) return fail(503, "full_today");
    await env.CONNECTION_LOG.put(feedbackKeyOf(name), feedbackFile(received, feedback), { httpMetadata: { contentType: "application/json" } });
    const keys = screenshots.map((shot, i) => screenshotKeyOf(name, i + 1, shot.type));
    try {
      await Promise.all(screenshots.map((shot, i) => env.CONNECTION_LOG.put(keys[i]!, shot.bytes, { httpMetadata: { contentType: shot.type } })));
    } catch (e) {
      // Not kept, then: the feedback goes, and what was written of its screenshots with it, as far as the bucket takes it.
      await env.CONNECTION_LOG.delete([feedbackKeyOf(name), ...keys]).catch(() => undefined);
      throw e;
    }
  } catch (e) {
    throw new Internal("feedback", e);
  }
  return { status: 204, body: undefined };
}

/** Asks the faces of cards; a failure is `faces`. */
async function askFaces<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    throw new Internal("faces", e);
  }
}

/** How long a cache may keep the list of faces, in seconds: a face listed or unlisted shows within five minutes. */
const FACES_LIST_CACHE = "public, max-age=300";
const NEW_LISTINGS_WINDOW_MS = 30 * 24 * 60 * 60 * 1_000;
const NEW_LISTINGS_LIMIT = 30;

/**
 * `GET /api/v1/faces`: the faces a card can have now, by code, each with its
 * name, credit, thumbnail and designer; the categories in display order, each with
 * its faces in order, with the server's categories first; and the faces
 * of the row under "你的島民證明", in order (#736,
 * 定了的, 20). An unlisted face is
 * in none of them, and a category with no listed face is left out. The same
 * for everyone, so a cache may keep it.
 *
 * "熱門" is by the cards drawn with each face by their own choice as they
 * are at this moment (card-faces.ts, `uses`; #899); the numbers are in no
 * answer. "新上架" has up to 30 faces listed in the last 30 days, latest first.
 * Both leave out faces in the maintainer's politics category (#1054).
 */
async function getFaces(_request: Request, env: Env): Promise<Reply> {
  settings(env);
  const cardFaces = cardFacesOf(env);
  const [catalog, uses] = await Promise.all([askFaces(() => cardFaces.now()), askProofLog(() => cardFaces.uses())]);
  // A face whose offering is stopped is chosen by no card that does not have it: it is in no list to choose from (#1690).
  const stopped = new Set(catalog.stopped);
  const listed = catalog.faces.filter((f) => isSelectableFace(f, stopped));
  const codes = new Set(listed.map((f) => f.code));
  const only = (faces: readonly string[]): string[] => faces.filter((f) => codes.has(f));
  const politics = new Set(catalog.categories.find((c) => c.code === POLITICS_CATEGORY)?.faces);
  const forServerCategories = listed.filter((f) => !politics.has(f.code));
  const popular = { ...POPULAR, faces: byNumber(forServerCategories, (code) => (uses !== null && Object.hasOwn(uses, code) ? uses[code]! : 0)) };
  const at = now().getTime();
  const recent = forServerCategories.filter((f) => {
    const age = at - Date.parse(f.listedAt);
    return age >= 0 && age <= NEW_LISTINGS_WINDOW_MS;
  });
  const newListings = { ...NEW_LISTINGS, faces: byNumber(recent, () => 0).slice(0, NEW_LISTINGS_LIMIT) };
  // A category made before its code was reserved (faces.ts, makeCategory) is left out.
  const maintainers = catalog.categories.filter((c) => !isServerCategory(c.code)).map((c) => ({ code: c.code, name: c.name, faces: only(c.faces) }));
  return {
    status: 200,
    cache: FACES_LIST_CACHE,
    body: {
      faces: listed.map(listedFaceJson),
      categories: [popular, newListings, ...maintainers].filter((c) => c.faces.length > 0),
      row: only(catalog.row),
    },
  };
}

function listedFaceJson(f: Face) {
  return {
    ...faceJson(f),
    thumbnail: faceThumbnailPath(f.sha256),
    designer: f.designer,
    ...(f.maxOrdinal !== undefined && { max_ordinal: f.maxOrdinal }),
  };
}

async function getLimitedFaces(_request: Request, env: Env): Promise<Reply> {
  settings(env);
  const catalog = await askFaces(() => cardFacesOf(env).now());
  const stopped = new Set(catalog.stopped);
  const faces = catalog.faces.filter(f => f.maxOrdinal !== undefined && isOfferedFace(f, stopped));
  return { status: 200, cache: FACES_LIST_CACHE, body: { faces: faces.map(listedFaceJson) } };
}

/** A face of the list as the API gives it (`faces`, `card-page`): its code, name and credit, and where the credit leads or null. */
const faceJson = (f: Face): { code: string; name: string; credit: string; credit_url: string | null } => ({ code: f.code, name: f.name, credit: f.credit, credit_url: f.creditUrl === "" ? null : f.creditUrl });

/**
 * The body of `face-preview` and `card-page`: exactly these keys, each a
 * string, and `short_id` a short ID in its one spelling, never read
 * leniently as in an address. Null for anything else, which is `malformed`.
 */
async function readShortIdBody<K extends string>(request: Request, keys: readonly ("short_id" | K)[]): Promise<Record<"short_id" | K, string> | null> {
  const text = await readBody(request);
  const fields = text === null ? null : readStrings(text, keys);
  return fields === null || readShortIdInUrl(fields.short_id) !== fields.short_id ? null : fields;
}

/**
 * `POST /api/v1/face-preview`: the link preview's image of the card page of
 * a short ID as it would be with another face of the list (#687, 定了的, 5):
 * the account, the ordinal and the date are the card's, the face is the one
 * named. The short ID is in the body and never in the address (#736,
 * 定了的, 25; ADR-0039). Nothing is written and nothing is kept: not the
 * choice, not the image, not the request.
 */
async function postFacePreview(request: Request, env: Env): Promise<Reply> {
  settings(env);
  const fields = await readShortIdBody(request, ["short_id", "face"]);
  if (fields === null) return MALFORMED;
  const faces = cardFacesOf(env);
  const face = await askFaces(() => faces.listed(fields.face));
  if (face === null) return fail(404, "face_unknown");
  const { maxOrdinal } = face.listed;
  const page = await askProofLog(() => pageDataOfProofLog(env).cards(fields.short_id).catch((e: unknown) => {
    if (maxOrdinal !== undefined && e instanceof Error && (e.message === MISSING_ORDINAL || e.message === VIEWS_BEHIND)) return null;
    throw e;
  }));
  if (page === null) return fail(400, "not_eligible");
  const preview = cardImageOf(page);
  if (preview === null) return fail(404, "proof_unknown");
  if (maxOrdinal !== undefined && !eligibleForFace(maxOrdinal, preview.words.ordinal)) return fail(400, "not_eligible");
  const image = await askFaces(() => withPicture(faces, { ...preview, face }));
  return { status: 200, body: undefined, image: await cardImagePng(image) };
}

/**
 * `POST /api/v1/card-page`: what the card page of a short ID says now, as an
 * app keeps it (#736, 定了的, 6): of each card it lists with an account on
 * Threads, the account, the ordinal, the last card proof, the face it is
 * drawn with (null for the one the server draws itself), the version of its
 * image (`card-image`) and the card's records of today; and the daily
 * limit, which the page of faces says before a card is read (#736, 定了的,
 * 23). Every card: a short ID is not certain to be one card's (GLOSSARY.md,
 * 短編號), and the app keeps the one of its ordinal (#732). The short ID is
 * in the body and never in the address, as for a preview.
 */
async function postCardPage(request: Request, env: Env): Promise<Reply> {
  const { kind, dailyLimit } = settings(env);
  const fields = await readShortIdBody(request, ["short_id"]);
  if (fields === null) return MALFORMED;
  const faces = cardFacesOf(env);
  const { cards, today } = await askProofLog(() => pageDataOfProofLog(env).cards(fields.short_id));
  const visible = cards.filter((card) => visibleAccount(card) !== null);
  const shown = await askFaces(() => facesOfCards(faces, visible));
  const list = [...shown.values()].some(isPicture) ? (await askFaces(() => faces.now())).faces : [];
  const out = [];
  for (const card of cards) {
    const image = cardImageOf({ cards: [card], today }, shown);
    const hidden = currentHidden(card);
    const redacted = currentRedacted(card);
    if (image === null && !hidden && !redacted) continue; // Withdrawn.
    const { proofsOnLastDate, card: state } = await askProofLog(() => proofLogOf(env).cardState(scopeOf(kind), card.scopedId));
    const common = {
      ordinal: card.ordinal,
      last_card_proof: formatDay(card.lastCardProof),
      proofs_today: card.lastCardProof === today ? proofsOnLastDate : 0,
    };
    if (image === null) {
      const slot = redacted && state?.slots.get("threads");
      out.push({
        ...common, account: null, face: null, card_image_version: null,
        display_stop: redacted ? "redacted" : "account_owner",
        ...(redacted && { redacted_seq: card.redactedSeq }),
        ...(slot && { switches_left: MAX_SWITCHES - slot.switchCount }),
      });
      continue;
    }
    const { face } = image;
    const listed = isPicture(face) ? list.find((f) => f.code === face.name) : undefined;
    out.push({
      ...common, account: image.words.account,
      face: listed === undefined ? null : faceJson(listed),
      card_image_version: await cardImageVersion(image),
    });
  }
  if (!out.length) return fail(404, "proof_unknown");
  return ok({ cards: out, daily_limit: dailyLimit });
}

/** The public display setting of one Threads account, with no card details in the request. */
async function postAccountDisplay(request: Request, env: Env): Promise<Reply> {
  const text = await readBody(request);
  const fields = text === null ? null : readStrings(text, ["account"]);
  if (fields === null || !isThreadsUsername(fields.account)) return MALFORMED;
  const { owner, cards } = await askProofLog(() => pageDataOfProofLog(env).account("threads", fields.account));
  if (owner === undefined) return ok({ selection: null });
  if (owner.only === null) return ok({ selection: "none" });
  return ok({ selection: "only", visible_card: cards[0]?.scopedId ?? null });
}

/**
 * The body of `card-image`: exactly `short_id`, a short ID in its one
 * spelling, and `ordinal`, a whole number from 1. Null for anything else,
 * which is `malformed`.
 */
async function readCardImageBody(request: Request): Promise<{ short_id: string; ordinal: number } | null> {
  const text = await readBody(request);
  const v = text === null ? undefined : parseJson(text);
  if (!(v instanceof Map) || v.size !== 2) return null;
  const short = v.get("short_id");
  const ordinal = v.get("ordinal");
  if (typeof short !== "string" || readShortIdInUrl(short) !== short) return null;
  if (typeof ordinal !== "number" || !Number.isSafeInteger(ordinal) || ordinal < 1) return null;
  return { short_id: short, ordinal };
}

/**
 * `POST /api/v1/card-image`: the image of one card of a short ID as it is
 * drawn now, the card of that ordinal: the image the card page's link
 * preview is when the short ID is that card's alone, which an app keeps on
 * the phone to show the card (#736, 定了的, 6; ADR-0016). The short ID is in
 * the body and never in the address, as for a preview. Nothing is written
 * and nothing is kept.
 */
async function postCardImage(request: Request, env: Env): Promise<Reply> {
  settings(env);
  const fields = await readCardImageBody(request);
  if (fields === null) return MALFORMED;
  const faces = cardFacesOf(env);
  const { cards, today } = await askProofLog(() => pageDataOfProofLog(env).cards(fields.short_id));
  const card = cards.find((c) => c.ordinal === fields.ordinal);
  if (!card || visibleAccount(card) === null) return fail(404, "proof_unknown");
  const shown = await askFaces(() => facesOfCards(faces, [card]));
  const current = cardImageOf({ cards: [card], today }, shown);
  if (!current) return fail(404, "proof_unknown");
  const image = await askFaces(() => withPicture(faces, current));
  return { status: 200, body: undefined, image: await cardImagePng(image) };
}

/** What the API is given besides the environment: the pieces that are behind an interface, so that each can be replaced by itself. */
export interface ApiParts {
  /** Warms the verifier on a challenge and verifies each submitted proof (verify.ts). */
  readonly verifier: WarmableVerifier;
}

interface Endpoint {
  readonly method: string;
  /**
   * The class its requests are counted in, by where they come from
   * (rate-limit.ts; ADR-0026). The three of a card proof each have their
   * own. `config`, `fingerprint`, `rebuild`
   * and `faces` are public reads, counted together: anyone may ask them at
   * any time, and two of them ask the proof log's object every time. Counts
   * are a class of their own
   * (ADR-0032): a page sends several for one card proof. Feedback is one
   * too (ADR-0041): each is stored, and for 90 days. A face's preview and a
   * card page each have their own (#687, ADR-0026's third layer): a preview
   * draws an image, and neither is to slow a card proof down. A card's image
   * (`card-image`) draws one too, and is counted with the previews. So does
   * choosing a face (#687): a cardholder may choose again and again for 30
   * minutes, which must not use up the card proof's own.
   */
  readonly rate: RateClass;
  readonly handle: (request: Request, env: Env, parts: ApiParts, notes: Notes) => Promise<Reply>;
}

const ENDPOINTS: ReadonlyMap<string, Endpoint> = new Map([
  ["/api/v1/challenges", { method: "POST", rate: "challenges", handle: postChallenge }],
  ["/api/v1/card-state", { method: "POST", rate: "card_state", handle: postCardState }],
  ["/api/v1/records", { method: "POST", rate: "records", handle: postRecord }],
  ["/api/v1/card-face", { method: "POST", rate: "card_face", handle: postCardFace }],
  ["/api/v1/config", { method: "GET", rate: "public_reads", handle: getConfig }],
  ["/api/v1/fingerprint", { method: "GET", rate: "public_reads", handle: getFingerprint }],
  ["/api/v1/rebuild", { method: "GET", rate: "public_reads", handle: getRebuild }],
  ["/api/v1/counts", { method: "POST", rate: "counts", handle: postCount }],
  ["/api/v1/feedback", { method: "POST", rate: "feedback", handle: postFeedback }],
  ["/api/v1/limited-faces", { method: "GET", rate: "public_reads", handle: getLimitedFaces }],
  ["/api/v1/faces", { method: "GET", rate: "public_reads", handle: getFaces }],
  ["/api/v1/face-preview", { method: "POST", rate: "face_previews", handle: postFacePreview }],
  ["/api/v1/card-page", { method: "POST", rate: "card_pages", handle: postCardPage }],
  ["/api/v1/account-display", { method: "POST", rate: "public_reads", handle: postAccountDisplay }],
  ["/api/v1/card-image", { method: "POST", rate: "face_previews", handle: postCardImage }],
]);

/** Whether the API answers for this path: everything under /api/. */
export function isApiPath(pathname: string): boolean {
  return pathname.startsWith("/api/");
}

/** A new request ID: 8 random bytes. It identifies nothing but this one answer. */
function requestId(): string {
  return hexOf(crypto.getRandomValues(new Uint8Array(8)));
}

/**
 * Answers a request under /api/. `later` takes work the answer does not
 * wait for (the request's `waitUntil`): warming the verifiers or writing the connection log.
 */
export async function api(request: Request, env: Env, parts: ApiParts, later: (work: Promise<unknown>) => void): Promise<Response> {
  const { pathname } = new URL(request.url);
  const timing: Notes["timing"] = pathname === "/api/v1/records" && request.method === "POST"
    ? { started: performance.now(), day: taiwanDay(now().getTime()), verification: { detailed: submitTimingEnabled(env) } }
    : undefined;
  const id = requestId();
  // The entry's write is promised to the runtime when the submission is counted, not when the answer is ready:
  // a request whose client left in between is still worked to its end, and its entry written.
  let written: () => void = () => {};
  const notes: Notes = {
    later,
    timing,
    count(submission) {
      this.counted = submission;
      later(new Promise<void>((resolve) => (written = resolve)));
    },
  };
  const endpoint = ENDPOINTS.get(pathname);
  let reply: Reply;
  if (endpoint === undefined) reply = fail(404, "not_found");
  else if (request.method !== endpoint.method) reply = { ...fail(405, "method_not_allowed"), allow: endpoint.method };
  // Before anything of the request is read and before the proof log's object is asked: a request over its
  // class's limit costs nothing more, counts towards no challenge, and leaves nothing in the connection log.
  else if (!(await withinLimit(env, endpoint.rate, request))) reply = { ...fail(429, "rate_limited"), retryAfter: RETRY_AFTER_SECONDS };
  // The site-wide limit counts the one `config` a client asks for when a card proof starts, and no other request
  // (rate-limit.ts, withinStarts; ADR-0026). Over it, the cardholder is told before a card is read.
  else if (pathname === "/api/v1/config" && new URL(request.url).searchParams.has("start") && !(await withinStarts(env, request))) reply = { ...fail(503, "busy"), retryAfter: RETRY_AFTER_SECONDS };
  else {
    try {
      reply = await endpoint.handle(request, env, parts, notes);
    } catch (e) {
      // The path is one of the endpoints' own, not what the client wrote; the
      // error is named by its class and the step, never by its message.
      const cause = e instanceof Internal ? e.cause : e;
      if (isOverloaded(cause)) {
        // The proof log's object, or the admin's switch's, is overloaded: not to be asked again at once (ADR-0026).
        const object = e instanceof Internal && (e.where === "card_proofs_switch" || e.where === "faces") ? e.where : "proof_log";
        console.error(JSON.stringify({ event: `${object}_overloaded`, id, endpoint: pathname }));
        reply = { ...fail(503, "busy"), retryAfter: RETRY_AFTER_SECONDS };
      } else {
        console.error(JSON.stringify({ event: "internal_error", id, endpoint: pathname, where: e instanceof Internal ? e.where : "handler", error: cause instanceof Error ? cause.name : "unknown" }));
        reply = fail(500, "internal");
      }
    }
  }
  if (notes.counted !== undefined) {
    const seq = reply.status === 201 ? (reply.body as { seq: number }).seq : undefined;
    const end = seq !== undefined ? { status: reply.status, seq } : { status: reply.status, error: (reply.body as { error: string }).error };
    // Not awaited: the answer is the same whether the entry is written or not (connection-log.ts).
    void writeEntry(env.CONNECTION_LOG, entryOf(request, id, now(), notes.counted, end)).then(written);
  }
  const headers = new Headers({
    ...(reply.image !== undefined ? { "Content-Type": "image/png" } : reply.body !== undefined && { "Content-Type": "application/json" }),
    "Cache-Control": reply.cache ?? "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Request-Id": id,
  });
  if (reply.allow !== undefined) headers.set("Allow", reply.allow);
  if (reply.retryAfter !== undefined) headers.set("Retry-After", String(reply.retryAfter));
  const response = new Response(reply.image ?? (reply.body === undefined ? null : JSON.stringify(reply.body)), { status: reply.status, headers });
  if (timing !== undefined && timing.issuer !== undefined) {
    const { day, issuer, verification } = timing;
    const band = submitBand(performance.now() - timing.started);
    const cold = verification.cold === true;
    later(Promise.resolve().then(() => verifierStatsOf(env).addSubmission(day, issuer, band, cold, verification.attempts ?? [])).catch(() => {}));
  }
  // On both sites, in the live log: which instances gave this submission no verdict, and why.
  if (timing?.verification.attempts?.length) {
    console.error(JSON.stringify({ event: "verifier_unavailable", id, issuer: timing.issuer, status: reply.status, attempts: timing.verification.attempts }));
  }
  if (timing?.issuer !== undefined && timing.verification.detailed) {
    const verification = timing.verification;
    console.log(JSON.stringify({
      event: "submit_timing",
      id,
      issuer: timing.issuer,
      before_verify_ms: timing.beforeVerifyMs ?? null,
      cold: verification.cold ?? false,
      waited_ms: verification.waitedMs ?? null,
      attempts: verification.attempts ?? [],
      verifier_status: verification.status ?? null,
      key_loaded: verification.keyLoaded ?? null,
      key_load_ms: verification.keyLoadMs ?? null,
      verify_ms: verification.verifyMs ?? null,
      verifier_rtt_ms: verification.roundTripMs ?? null,
      accept_ms: timing.acceptMs ?? null,
      verifier_isolate: verification.isolate ?? null,
      proof_log_isolate: timing.proofLogIsolate ?? null,
      total_ms: elapsedMs(timing.started),
    }));
  }
  return response;
}
