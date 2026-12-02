// The API under /api/ (docs/api/card-proof.md): challenges, card-state,
// records, card-face, config and counts; ballots (docs/api/ballots.md); the
// list of faces, a preview of a card with another face and what a card page
// says now (#726); and feedback (docs/api/feedback.md).
//
// Every answer has an `X-Request-Id` and sets no cookie and no CORS header.
// An answer is JSON, but for a count's, which has no body, and a preview's,
// which is a PNG. Every answer is `Cache-Control: no-store` and so has a
// request ID of its own, but for the list of faces when it is answered:
// that is the same for everyone and a cache may keep it, and with it its
// request ID, which nobody reports, as nothing goes wrong in it. The back end keeps a
// connection log of two kinds of request and no other (ADR-0022): a
// submission of a record, and a submission of a ballot (ADR-0042), that the
// proof log's object counted, written by connection-log.ts with the IP
// address it came from, kept 31 days; of a ballot nothing that says which
// ballot it was. For any other request nothing is written. When the back end itself fails it
// writes one line, with the request ID, the endpoint and where it failed,
// to the live log, which is not kept. That line holds nothing that came in
// the request and nothing of the error's own text, which could quote it.
//
// Every endpoint reads the environment's settings first (settings.ts): with
// a `PROOF_LOG_KIND` that names no proof log, none of them answers anything but
// `500`.
import { ISSUERS, now } from "#target";
import { hexOf } from "iamreal-protocol/bytes.ts";
import { parseChallenge } from "iamreal-protocol/challenge.ts";
import { type Day, formatDay } from "iamreal-protocol/date.ts";
import { EMPTY_FINGERPRINT } from "iamreal-protocol/record.ts";
import { EMPTY_SLOT } from "iamreal-protocol/record-rules.ts";
import { lookupScope, scopeOf } from "iamreal-protocol/scope.ts";
import { parseScopedId, readShortIdInUrl } from "iamreal-protocol/scoped-id.ts";
import { voteScopeMonth } from "./vote-scope.ts";
import { readCountText } from "iamreal-protocol/counts.ts";
import { monthInTaiwan, readBallot } from "./ballot-submission.ts";
import { type CardFaces, cardFacesOf, facesOfCards, withPicture } from "./card-faces.ts";
import { cardProofsSwitchOf } from "./card-proofs-switch.ts";
import { type CountedSubmission, ballotEntryOf, entryOf, writeEntry } from "./connection-log.ts";
import { countsOf, countsPerMinuteOf } from "./counts.ts";
import { facesOf } from "./faces.ts";
import { type Feedback, MAX_FEEDBACK_BYTES, MAX_FEEDBACK_FORM_BYTES, type Screenshot, dayIsFull, feedbackFile, feedbackKeyOf, feedbackName, feedbackPerDayOf, readFeedback, readFeedbackForm, receivedAt, screenshotKeyOf } from "./feedback.ts";
import { parseJson, readStrings } from "./json.ts";
import { RETRY_AFTER_SECONDS, type RateClass, isOverloaded, withinLimit, withinStarts } from "./rate-limit.ts";
import { ballotVerifies, recordVerifies } from "./record-proof.ts";
import { type AcceptAnswer, type BallotAnswer, type BallotRefusal, CRL_MAX_AGE_DAYS, type FaceChoice, OTHER_SCHEMA, type RecordRefusal, type SubmissionRefusal, proofLogOf } from "./proof-log.ts";
import type { CardsOfShortId } from "./page-data.ts";
import { type Face, POPULAR, count, faceThumbnailPath, popularOrder } from "./face-list.ts";
import { type CardImage, cardImagePng, cardImageVersion } from "./pages/card-image.ts";
import { ISLAND_FACE, isPicture } from "./pages/proof-card.ts";
import { cardImageOf } from "./pages/proof.ts";
import { proofLogSettingsOf } from "./settings.ts";
import { type SlotJson, slotToJson } from "./slot-json.ts";
import { readSubmission } from "./submission.ts";
import type { ProofVerifier } from "./verify.ts";

/** The largest request body read, in bytes: a longer one is `malformed`. */
export const MAX_BODY_BYTES = 64 * 1024;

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
 * A ballot the proof log's object counted, as far as the connection log
 * keeps it: that it was one. `postBallot` hands over nothing of the ballot,
 * so no entry can hold any of it (ADR-0042).
 */
const COUNTED_BALLOT = "ballot";

/**
 * What an endpoint leaves for `api` beside its answer, also when it throws:
 * the submission the proof log's object counted, if the request was one, or
 * that it was a ballot the object counted. Only those requests get an entry
 * of the connection log.
 */
interface Notes {
  counted?: CountedSubmission | typeof COUNTED_BALLOT;
  /**
   * Called by `postRecord` and `postBallot` the moment the object counted
   * the submission. From then on the request is kept alive until its entry
   * is written, also if the client goes away before the answer.
   */
  count(submission: CountedSubmission | typeof COUNTED_BALLOT): void;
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
const REFUSAL_STATUS: Readonly<Record<SubmissionRefusal | RecordRefusal | BallotRefusal, number>> = {
  scope_month: 400,
  challenge_month: 400,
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
};

const refuse = (code: SubmissionRefusal | RecordRefusal | BallotRefusal): Reply => fail(REFUSAL_STATUS[code], code);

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
 *              face a card chooses or a ballot names is listed, or for a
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

/**
 * Whether taking card proofs is stopped: by the setting CARD_PROOFS_PAUSED,
 * or by the admin's switch (card-proofs-switch.ts), which is not asked when
 * the setting says so. A failure to ask it is `card_proofs_switch`, or, when
 * the object is overloaded, `busy`, as the proof log's is.
 */
async function cardProofsPaused(env: Env): Promise<boolean> {
  if (settings(env).cardProofsPaused) return true;
  try {
    return await cardProofsSwitchOf(env).paused();
  } catch (e) {
    throw new Internal("card_proofs_switch", e);
  }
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
async function postChallenge(_request: Request, env: Env): Promise<Reply> {
  // The maintainer stopped taking card proofs: no challenge, and the object is not asked.
  if (await cardProofsPaused(env)) return refuse("paused");
  const issued = await askProofLog(() => proofLogOf(env).issueChallenge());
  return issued.challenge === null ? refuse("paused") : ok({ challenge: issued.challenge });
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
 *   3. here: the record verifies (`proof`), outside the object, so that a
 *      proof being verified does not hold up the proof log;
 *   4. the object: the challenge again, the back end's rule on `smt_root`
 *      (`crl_stale`, `root`), the record rules; then the record is written.
 *
 * A verifier that could not run gives no verdict: the answer is `500`, and
 * the object is not asked to write anything.
 *
 * From step 2 on, once the object counted the submission, it is one the
 * connection log keeps (`notes.counted`), however it ends: the challenge is
 * one the back end issued, and a challenge is counted five times at most,
 * so how many entries there are is not up to whoever sends requests.
 */
async function postRecord(request: Request, env: Env, parts: ApiParts, notes: Notes): Promise<Reply> {
  const { kind } = settings(env);
  const text = await readBody(request);
  if (text === null) return MALFORMED;
  const submission = readSubmission(kind, text);
  if (typeof submission === "string") return fail(400, submission);
  // The device ID stays here: what goes on to the object and into the record is `fields` alone.
  const { fields, deviceId } = submission;
  // The maintainer stopped taking card proofs: before the object, as its own `paused` is, so the submission does not count.
  if (await cardProofsPaused(env)) return refuse("paused");

  const proofLog = proofLogOf(env);
  const begun = await askProofLog(() => proofLog.beginSubmission(fields.challenge));
  if (begun !== "ok") return refuse(begun);
  notes.count({ deviceId, body: text });

  let verifies: boolean;
  try {
    verifies = await recordVerifies(fields, ISSUERS, parts.verifier);
  } catch (e) {
    throw new Internal("verifier", e);
  }
  if (!verifies) return fail(400, "proof");

  // The type is named: left to itself it is inferred from the first member of the union alone.
  const answer = await askProofLog<AcceptAnswer>(() => proofLog.accept(fields));
  if (answer.outcome === "refused") return refuse(answer.code);
  const { seq, recordHash, ordinal, kinds, page, facePermit } = answer.record;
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
    body: { seq, record_hash: recordHash, ordinal, card_image_version: version, kinds: kinds.map((k) => ({ platform: k.platform, kind: k.kind, username: k.username, account_cards: k.accountCards })), face_permit: facePermit },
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
 * permit its last card proof gave (#687, 定了的 3; docs/api/card-proof.md).
 * The request is read as `card-state` reads its own, with two keys more;
 * the face is looked up in the list, then the proof log's object checks the
 * permit and writes the choice (proof-log.ts, `chooseFace`). The answer is
 * the version of the card page's link preview with the face. Nothing of the
 * proof log changes, and nothing is kept of the request: it is no
 * submission, and has no entry in the connection log.
 */
async function postCardFace(request: Request, env: Env): Promise<Reply> {
  const { kind } = settings(env);
  const text = await readBody(request);
  if (text === null) return MALFORMED;
  const fields = readStrings(text, ["scope_string", "scoped_id", "face_permit", "face"]);
  if (fields === null) return MALFORMED;
  if (!lookupScope(kind, fields.scope_string)) return MALFORMED;
  if (parseScopedId(fields.scoped_id) === null) return MALFORMED;
  const listed = (await askFaces(() => cardFacesOf(env).listed(fields.face))) !== null;
  const choice = await askProofLog<FaceChoice>(() => proofLogOf(env).chooseFace(fields.scope_string, fields.scoped_id, fields.face_permit, fields.face, listed));
  if (!choice.chosen) return fail(400, choice.why);
  return ok({ card_image_version: await previewVersion(env, choice.page) });
}

/**
 * `POST /api/v1/ballots`: one ballot of the vote on card faces (ADR-0042;
 * spec/ballot.md). The checks run in the order of docs/api/ballots.md, and
 * the first that fails gives the error:
 *
 *   1. here: the request is read and every field's format checked
 *      (`malformed`, `scope`); the vote scope is the one of the month it is
 *      now in Taiwan (`scope_month`) and the challenge's date is in that
 *      month (`challenge_month`); card proofs are not stopped (`paused`);
 *      the face is listed (`face_unlisted`, asked of the list's object). A
 *      ballot that ends here does not count, and the proof log's object is
 *      not asked;
 *   2. the proof log's object: the challenge, as for a record; this
 *      submission is counted;
 *   3. here: the ballot's proof verifies (`proof`);
 *   4. the object: the month and the challenge again, the back end's rule
 *      on `smt_root`, the limit of a day; then the ballot is kept.
 *
 * From step 2 on the request is one the connection log keeps, and all it
 * is told is that a ballot was counted: the entry has nothing of the body,
 * whether the ballot was kept or not (connection-log.ts).
 *
 * Nothing of the proof log is read or written for a ballot, and the answer
 * says only whether it is the card's first of this vote scope or a change.
 */
async function postBallot(request: Request, env: Env, parts: ApiParts, notes: Notes): Promise<Reply> {
  const { kind } = settings(env);
  const text = await readBody(request);
  if (text === null) return MALFORMED;
  const ballot = readBallot(kind, text);
  if (typeof ballot === "string") return fail(400, ballot);
  // A vote scope of another month than this one, the month just over among them: its vote takes no ballot.
  const month = voteScopeMonth(kind, ballot.scopeString);
  if (month !== monthInTaiwan(now().getTime())) return refuse("scope_month");
  // Check 3 of a ballot (spec/ballot.md), which needs nothing but the ballot: no ballot is kept that counting again would not count.
  const date = parseChallenge(ballot.challenge);
  if (date === null || formatDay(date).slice(0, 7) !== month) return refuse("challenge_month");
  if (await cardProofsPaused(env)) return refuse("paused");
  const listed = await askFaces(() => facesOf(env).listed(ballot.face));
  if (listed === null) return fail(400, "face_unlisted");

  const proofLog = proofLogOf(env);
  const begun = await askProofLog(() => proofLog.beginBallot(ballot.challenge));
  if (begun !== "ok") return refuse(begun);
  notes.count(COUNTED_BALLOT);

  let verifies: boolean;
  try {
    verifies = await ballotVerifies(ballot, ISSUERS, parts.verifier);
  } catch (e) {
    throw new Internal("verifier", e);
  }
  if (!verifies) return fail(400, "proof");

  const answer = await askProofLog<BallotAnswer>(() => proofLog.acceptBallot(ballot));
  if (answer.outcome === "refused") return refuse(answer.code);
  return { status: 201, body: { kind: answer.kind } };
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
 * `GET /api/v1/config`: whether the maintainer stopped taking card proofs
 * (`cardProofsPaused`),
 * the CRL age bound, the platform table of this proof log, in ascending
 * order of platform ID, and the minimum app version (src/min-app.ts). The Worker answers without asking the
 * proof log's object.
 */
async function getConfig(_request: Request, env: Env): Promise<Reply> {
  const { platforms, minApp } = settings(env);
  return ok({
    paused: await cardProofsPaused(env),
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
  return ok(line === null ? { date: null, count: 0, fingerprint: EMPTY_FINGERPRINT } : { date: formatDay(line.date), count: line.count, fingerprint: line.fingerprint });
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
  return ok(rebuild === null ? { name: null, status: null, records: 0, reason: null } : { name: rebuild.token, status: rebuild.status, records: rebuild.records, reason: rebuild.reason });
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

/**
 * `GET /api/v1/faces`: the faces a card can have now, by code, each with its
 * name, its credit, the path of its thumbnail on this site and its count of
 * the vote; the categories, in the order they are shown, each with its
 * faces in order, "熱門" first; the faces of the row under "你的島民證明",
 * in order (#736, 定了的, 20); and which month's counts these are, made on
 * which date. An unlisted face is in none of them, and a category with no
 * listed face is left out. The same for everyone, so a cache may keep it.
 *
 * The counts are the ones the proof log's object made last (proof-log.ts,
 * `#dailyBallotCount`), once a day: "熱門" is in their order, and no other
 * category, nor the row, reads them (#747, 定了的, 9).
 */
async function getFaces(_request: Request, env: Env): Promise<Reply> {
  settings(env);
  const [now, counts] = await Promise.all([askFaces(() => cardFacesOf(env).now()), askProofLog(() => proofLogOf(env).ballotCounts())]);
  const listed = now.faces.filter((f) => f.unlistedAt === null);
  const codes = new Set(listed.map((f) => f.code));
  const only = (faces: readonly string[]): string[] => faces.filter((f) => codes.has(f));
  const popular = { code: POPULAR.code, name: POPULAR.name, faces: popularOrder(listed, counts.votes, counts.monthBefore) };
  return {
    status: 200,
    cache: FACES_LIST_CACHE,
    body: {
      faces: listed.map((f) => ({ ...faceJson(f), thumbnail: faceThumbnailPath(f.sha256), votes: count(counts.votes, f.code) })),
      // A category of the maintainer's with the code of 熱門, made before the code was kept (faces.ts, setCategory), is left out.
      categories: [popular, ...now.categories.filter((c) => c.code !== POPULAR.code).map((c) => ({ code: c.code, name: c.name, faces: only(c.faces) }))].filter((c) => c.faces.length > 0),
      row: only(now.row),
      vote: { month: counts.month, counted_on: counts.countedOn },
    },
  };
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
 * The card page of a short ID as the link preview draws it (pages/proof.ts,
 * `cardImageOf`), with the face it is drawn with now, and the card's scoped
 * ID and the date it was read on; null when the short ID resolves to no card
 * with an account on Threads (none, several, or one withdrawn from every
 * account), which is the page with no link preview of its own.
 */
async function cardPageOf(env: Env, faces: CardFaces, short: string): Promise<{ image: CardImage; scopedId: string; today: Day } | null> {
  const found = await askProofLog(() => proofLogOf(env).pageCards(short));
  if (found.cards.length !== 1) return null;
  const { scopedId } = found.cards[0]!;
  const face = await askFaces(async () => (await faces.shown(await faces.chosen(scopedId))) ?? ISLAND_FACE);
  const image = cardImageOf(found, new Map([[scopedId, face]]));
  return image === null ? null : { image, scopedId, today: found.today };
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
  const card = await cardPageOf(env, faces, fields.short_id);
  if (card === null) return fail(404, "proof_unknown");
  const image = await askFaces(() => withPicture(faces, { ...card.image, face }));
  return { status: 200, body: undefined, image: await cardImagePng(image) };
}

/**
 * The cards a short ID resolves to that have an account on Threads, in
 * ascending order of scoped ID, each as the link preview of a page of that
 * card alone draws it (pages/proof.ts, `cardImageOf`), with the face it is
 * drawn with now; and the date of today. A card withdrawn from every
 * account is left out: there is no card to draw.
 */
async function drawnCardsOf(env: Env, faces: CardFaces, short: string): Promise<{ cards: { image: CardImage; scopedId: string }[]; today: Day }> {
  const found = await askProofLog(() => proofLogOf(env).pageCards(short));
  const cards: { image: CardImage; scopedId: string }[] = [];
  for (const card of found.cards) {
    const face = await askFaces(async () => (await faces.shown(await faces.chosen(card.scopedId))) ?? ISLAND_FACE);
    const image = cardImageOf({ ...found, cards: [card] }, new Map([[card.scopedId, face]]));
    if (image !== null) cards.push({ image, scopedId: card.scopedId });
  }
  return { cards, today: found.today };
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
  const { cards, today } = await drawnCardsOf(env, faces, fields.short_id);
  if (cards.length === 0) return fail(404, "proof_unknown");
  const list = cards.some((c) => isPicture(c.image.face)) ? (await askFaces(() => faces.now())).faces : [];
  const out = [];
  for (const { image, scopedId } of cards) {
    const { words, face } = image;
    const listed = isPicture(face) ? list.find((f) => f.code === face.name) : undefined;
    const { proofsOnLastDate } = await askProofLog(() => proofLogOf(env).cardState(scopeOf(kind), scopedId));
    out.push({
      account: words.account,
      ordinal: words.ordinal,
      last_card_proof: formatDay(words.checkedOn),
      face: listed === undefined ? null : faceJson(listed),
      card_image_version: await cardImageVersion(image),
      proofs_today: words.checkedOn === today ? proofsOnLastDate : 0,
    });
  }
  return ok({ cards: out, daily_limit: dailyLimit });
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
  const { cards } = await drawnCardsOf(env, faces, fields.short_id);
  const card = cards.find((c) => c.image.words.ordinal === fields.ordinal);
  if (card === undefined) return fail(404, "proof_unknown");
  const image = await askFaces(() => withPicture(faces, card.image));
  return { status: 200, body: undefined, image: await cardImagePng(image) };
}

/** What the API is given besides the environment: the pieces that are behind an interface, so that each can be replaced by itself. */
export interface ApiParts {
  /** Verifies the proof of a submitted record (verify.ts). */
  readonly verifier: ProofVerifier;
}

interface Endpoint {
  readonly method: string;
  /**
   * The class its requests are counted in, by where they come from
   * (rate-limit.ts; ADR-0026). The three of a card proof each have their
   * own, and so have ballots (ADR-0042): sending them does not use up what
   * a network may send of card proofs. `config`, `fingerprint`, `rebuild`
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
  ["/api/v1/ballots", { method: "POST", rate: "ballots", handle: postBallot }],
  ["/api/v1/card-face", { method: "POST", rate: "card_face", handle: postCardFace }],
  ["/api/v1/config", { method: "GET", rate: "public_reads", handle: getConfig }],
  ["/api/v1/fingerprint", { method: "GET", rate: "public_reads", handle: getFingerprint }],
  ["/api/v1/rebuild", { method: "GET", rate: "public_reads", handle: getRebuild }],
  ["/api/v1/counts", { method: "POST", rate: "counts", handle: postCount }],
  ["/api/v1/feedback", { method: "POST", rate: "feedback", handle: postFeedback }],
  ["/api/v1/faces", { method: "GET", rate: "public_reads", handle: getFaces }],
  ["/api/v1/face-preview", { method: "POST", rate: "face_previews", handle: postFacePreview }],
  ["/api/v1/card-page", { method: "POST", rate: "card_pages", handle: postCardPage }],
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
 * wait for (the request's `waitUntil`): the entry of the connection log.
 */
export async function api(request: Request, env: Env, parts: ApiParts, later: (work: Promise<unknown>) => void): Promise<Response> {
  const id = requestId();
  // The entry's write is promised to the runtime when the submission is counted, not when the answer is ready:
  // a request whose client left in between is still worked to its end, and its entry written.
  let written: () => void = () => {};
  const notes: Notes = {
    count(submission) {
      this.counted = submission;
      later(new Promise<void>((resolve) => (written = resolve)));
    },
  };
  const { pathname } = new URL(request.url);
  const endpoint = ENDPOINTS.get(pathname);
  let reply: Reply;
  if (endpoint === undefined) reply = fail(404, "not_found");
  else if (request.method !== endpoint.method) reply = { ...fail(405, "method_not_allowed"), allow: endpoint.method };
  // Before anything of the request is read and before the proof log's object is asked: a request over its
  // class's limit costs nothing more, counts towards no challenge, and leaves nothing in the connection log.
  else if (!(await withinLimit(env, endpoint.rate, request))) reply = { ...fail(429, "rate_limited"), retryAfter: RETRY_AFTER_SECONDS };
  // The site-wide limit counts the one `config` a client asks for when a card proof starts, and no other request
  // (rate-limit.ts, withinStarts; ADR-0026). Over it, the cardholder is told before a card is read.
  else if (pathname === "/api/v1/config" && new URL(request.url).searchParams.has("start") && !(await withinStarts(env))) reply = { ...fail(503, "busy"), retryAfter: RETRY_AFTER_SECONDS };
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
  if (notes.counted === COUNTED_BALLOT) {
    // The status and, for a ballot that was not kept, the error code: nothing else of the answer, nothing of the request's body.
    const error = reply.status === 201 ? null : (reply.body as { error: string }).error;
    void writeEntry(env.CONNECTION_LOG, ballotEntryOf(request, id, now(), reply.status, error)).then(written);
  } else if (notes.counted !== undefined) {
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
  return new Response(reply.image ?? (reply.body === undefined ? null : JSON.stringify(reply.body)), { status: reply.status, headers });
}
