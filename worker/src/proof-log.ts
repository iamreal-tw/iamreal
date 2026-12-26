// One proof log is one Durable Object, the proof log's only writer (ADR-0023).
// It issues challenges, counts the submissions of each, writes the records,
// answers for the state of a card, and keeps the newest CRLs the CRL mirror
// tells it of.
//
// What it keeps, in its SQLite:
//
//   challenges   the challenges it issued that have not expired
//   records      the records of the log files that are not in the data
//                bucket yet, each as its line of the log file
//   full_files   the full log files that were moved to the data bucket
//   cards        the record rules' state of each card (card-table.ts)
//   cards_copy   a copy of `cards`, only while the proof log is being
//                published (card-table.ts, `copyCards`)
//   proof log       one row: what is true of the proof log as a whole
//   newest_crls  the newest CRLs, as the CRL mirror last told them
//   published    the lines of the fingerprint file: the days the proof log was
//                published on
//   first_day    one row: the date the proof log is published after
//   summary_written  one row: the date of the newest line whose
//                declaration summary was written
//   view_*       the views: what the visitors' pages read (views.ts)
//   face_permits the permits to choose a face (face-permits.ts) that have not
//                expired, one to a card at most
//   card_faces   the face each card chose (#687, 定了的 2)
//   face_map_snapshot  current declarations and choices during the daily write
//
// The views are derived from the records: they are written with each record,
// in its transaction, and can be cleared and written again from the records
// at any time. The rules' state (`cards`) cannot: it is kept apart from
// them, and nothing that decides about a record reads a view.
//
// `face_permits` and `card_faces` are neither: they are no part of the proof
// log and are computed from nothing in it. A rebuild from the proof log
// (rebuild.ts) does not touch them; clearing the test log, which is a new
// object, leaves them behind with the old one.
//
// Whether a record is valid is never decided here: that is the record rules'
// (protocol/, applyRecord), called with the state this object keeps. What
// this file decides is the back end's own: the challenge and which roots it
// takes today (docs/api/card-proof.md).
import { DurableObject } from "cloudflare:workers";
import { now } from "#target";
import { dropFaceMap, faceMap } from "./face-map.ts";
import { PROOF_LOG_PAGE_REVALIDATE } from "./headers.ts";
import { sha256Hex } from "iamreal-protocol/bytes.ts";
import { encodeBase32 } from "iamreal-protocol/base32.ts";
import { parseChallenge } from "iamreal-protocol/challenge.ts";
import { type CardRow, cardStateFileWriter, readCardStateFile } from "iamreal-protocol/card-state-file.ts";
import { declarationSummaryWriter, summaryCards } from "iamreal-protocol/declaration-summary.ts";
import { type Day, formatDay, parseDay, startOfTaiwanDay, taiwanDay } from "iamreal-protocol/date.ts";
import { EMPTY_FINGERPRINT, type FingerprintLine, LINES_PER_FILE, type RecordFields, type ProofLogRecord, fingerprintLine, hashList, hashListName, nextFingerprint, readRecordLine, recordHash, recordLine, proofLogFileName } from "iamreal-protocol/record.ts";
import { scopeOf } from "iamreal-protocol/scope.ts";
import { invalidateVisitorPages, visitorCache } from "./visitor-cache.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import { type CardState, type Kind, RULES_VERSION, applyList, applyRecord, newCard } from "iamreal-protocol/record-rules.ts";
import { PLATFORM as PAGES_PLATFORM } from "./pages/proof.ts";
import { type FacePermit, facePermitExpiresMs, facePermitKeyOf, facePermitSha256, newFacePermit, readSignedFacePermit, signFacePermit, signedFacePermitVerifies, signedPermitExpires } from "./face-permits.ts";
import { eligibleForFace, type FaceAvailability } from "./face-list.ts";
import { dropRetiredTables } from "./retired-tables.ts";
import { REDACTION_SHARDS_TABLE, SHARD_READS_PER_ROLLOVER, type ShardSummaries, prefixAccounts } from "./redaction-shards.ts";
import { CARD_TABLE, copiedCards, copyCards, dropCardsCopy, readCard, recordsOnDate, writeCard } from "./card-table.ts";
import { CRL_INDEX_KEY, CRL_TREE_ID, type CrlOrder, type KnownCrl, type NewestCrls, compareCrls, newestCrlLines, newestOfEach, readIndex } from "./crl-index.ts";
import { isolateName } from "./isolate.ts";
import { ISSUER_NAMES, type IssuerName } from "./issuers.ts";
import type { CardsOfAccount, CardsOfShortId, Counts, LogPart } from "./page-data.ts";
import {
  CACHE_DAILY,
  DAILY_JSON_LINES,
  CACHE_FULL_FILE,
  CACHE_FULL_HASH_LIST,
  FINGERPRINT_FILE,
  type FileBucket,
  PROOF_LOG_DIRECTORY,
  SUMMARY_DIRECTORY,
  SUMMARY_LATEST,
  TYPE_JSON_LINES,
  TYPE_TEXT,
  cardStateFileKey,
  deleteOldSummaries,
  lengthAndSha256,
  REDACTIONS_FILE,
  readFullFile,
  summaryKey,
  writeAndReadBack,
  writeStreamAndReadBack,
} from "./proof-log-files.ts";
import { accountCommitment, validSalt } from "iamreal-protocol/declaration-code.ts";
import { type Opening, type RedactionResult, type PlannedAccount, type RedactionTarget, type RedactionJob, appendJob, appendOnce, auditLine, fitsHistoryBudget, editOf, publicLines, rewriteAccount, rewriteState, sameTarget } from "./redaction-write.ts";
import type { RedactionLog, RedactionKind } from "iamreal-protocol/redactions.ts";
import { REDACTION_LINES_TABLE, bucketHistory, deferredLines, localHistory, savedHistoryDigest, PUBLISHED_REDACTIONS_TABLE, PUBLISHED_STATES, REBUILD_STATE_TABLE, type RebuildProgress, RebuildRefused, beginRebuild, dropPublishedStates, publishedStatesDate, rebuildProgress, rebuildStep } from "./rebuild.ts";
import { type ProofLogSettings, proofLogSettingsOf } from "./settings.ts";
import type { FaceProof } from "./studio-listing.ts";
import { type CardsSoFar, VIEW_TABLES, accountCards, cardsOfAccount, cardsOfShortId, clearViews, counts, findOrdinal, logRows, ordinalOf, ordinalsOwed, storedLines, summaryRecords, viewOf, viewSeq, writeView, writeViewsOf } from "./views.ts";

/**
 * A challenge can be used for less than this long after it is issued
 * (docs/api/card-proof.md): one issued exactly this long ago has expired.
 */
export const CHALLENGE_LIFETIME_MS = 10 * 60 * 1000;

/** A challenge can be submitted at most this many times (docs/api/card-proof.md): the sixth submission is `challenge_attempts`. */
export const MAX_SUBMISSIONS = 5;

/**
 * No card proof is accepted when the newest CRL of the issuer is more than
 * this many days old (spec/revocation-tree.md, "Who checks what"); `config`
 * announces it to devices.
 */
export const CRL_MAX_AGE_DAYS = 3;

/**
 * How long after the newest CRL of an issuer key was first told to the
 * object a challenge can be issued and its record still use the second
 * newest CRL's root (spec/revocation-tree.md, "Who checks what"): the 60
 * seconds a device can be served the index from the data domain's cache,
 * and the time between the mirror writing the index and telling the object.
 */
export const CRL_SWITCH_GRACE_MS = 2 * 60 * 1000;

/**
 * How long the object keeps when a CRL was first told, once the mirror no
 * longer tells it among the newest: longer than any CRL can be the newest
 * (CRL_MAX_AGE_DAYS after its date, and it is told no earlier than its
 * `thisUpdate`), so a round of the mirror that tells an older pair again
 * finds their first times.
 */
const CRL_ARRIVAL_KEPT_MS = 7 * 24 * 3600 * 1000;

/**
 * The tables. Every statement can run again on an object that has them.
 *
 * challenges: one row per challenge issued and not yet expired
 * (spec/challenge.md). `issued_ms` is when, in milliseconds since the epoch;
 * `submissions` how many times it was submitted (at most 5 count);
 * `accepted` is 1 once a record was written for it. Expired rows are deleted
 * (the timed work below), so a challenge that is not here is unknown.
 *
 * records: one row per record that is not in a log file of the data
 * bucket yet: the records of the last log file, which is not full, and
 * of a full one until it is moved (`#moveFile`). `seq` is the record's;
 * `line` its line of the log file, the LF included, so that a log
 * file is its lines in the order of `seq`, one after the other
 * (spec/record.md, "Lines and files"); `record_hash` its record hash;
 * `fingerprint` the proof log fingerprint once it is added,
 * `fingerprint(seq)`. The table came after the first three, with
 * SCHEMA_VERSION unchanged. Until their log file is in the data bucket the
 * rows are the only copy of those records, so the table only ever gains
 * columns: none is removed or comes to mean something else, and the primary
 * key stays (docs/challenge-card-state-settings.md, "改已經存在的表").
 *
 * full_files: one row per full log file that is in the data bucket and
 * whose records this object therefore no longer keeps (spec/record.md, "The
 * published proof log"). `records_before` is the number of records before the
 * file, the number in its name; `fingerprint_after` the proof log fingerprint
 * at its end, `fingerprint(records_before + LINES_PER_FILE)`, which is the first line
 * of the next file's record hash list; `file_sha256` the SHA-256 of the
 * file's bytes as they were written and read back. The files are those of
 * `records_before` 0, 100, 200 and so on, without a gap, and the rows of
 * `records` begin right after the last of them. The table came after the
 * others, with SCHEMA_VERSION unchanged.
 *
 * proof log: exactly one row (`id` 1), written when the object first starts.
 * `count` is the number of records; `fingerprint` their proof log fingerprint;
 * `latest_valid_date` the latest date among the valid records,
 * `YYYY-MM-DD`, or NULL without one; `rules_version` the version of the
 * record rules the rows of `cards` were computed by (spec/record-rules.md,
 * "The version number"); `schema_version` the SCHEMA_VERSION of the build
 * that made the tables.
 *
 * published: one row per line of the fingerprint file (spec/record.md,
 * "The published proof log"): a date in Taiwan on which the proof log was
 * published, `YYYY-MM-DD`, with the number of records and the proof log
 * fingerprint read at that moment. A confirmed row is immutable. A local row
 * whose line was never published expires when its date ends. The table is the
 * fingerprint file's source; the file in the data bucket is written from
 * it, whole, and read only to see that it is the beginning of what is
 * written over it (`#fingerprintFileToWrite`). `in_bucket` is 0 from the moment the row is
 * written until the fingerprint file was written with its line and read
 * back, then 1. The table came after the others, with SCHEMA_VERSION
 * unchanged.
 *
 * first_day: exactly one row (`id` 1), written when an object first
 * starts with a build that publishes: `date` is the date in Taiwan of that
 * start. The proof log is first published when the date after it begins, not
 * on the day the object, or the build, is new. SCHEMA_VERSION is unchanged.
 *
 * summary_written: at most one row (`id` 1): `date` is the date of the
 * newest line of `published` whose declaration summary was written
 * (`#dailySummary`), `YYYY-MM-DD`. No row: none was. The table came after
 * the others, with SCHEMA_VERSION unchanged: an object made without it
 * gets it, empty, when it next starts, and writes the summary of its
 * newest line then.
 *
 * retries: one row per piece of timed work whose last try failed
 * (`Retries`): `work` names the piece (`views`, `full_files`,
 * `publication`, `summary`, `face-map`), `failures` is how many tries in a row failed, `again_ms`
 * when it is tried again, in milliseconds since the epoch on the object's
 * clock. The row is deleted when the work is done. It is kept here and not
 * in memory because an object that has nothing to do for some seconds
 * leaves memory, and starts again when its alarm rings. The table came
 * after the others, with SCHEMA_VERSION unchanged: an object made without
 * it gets it, empty, when it next starts, which is an object with no
 * failure.
 *
 * newest_crls: for each issuer key, its newest usable CRLs as the CRL mirror
 * last told them (src/mirror.ts): `place` 0 is the newest. `root` is the
 * root of the CRL's tree, 64 lowercase hex digits; `crl_number` its
 * cRLNumber in decimal; `crl_date` its CRL date, `YYYY-MM-DD`; `sha256` the
 * file's digest (empty for a cached CRL whose digest the old build did not
 * store). An object made without this table gets it, empty, when it next
 * starts. SCHEMA_VERSION is unchanged.
 *
 * crl_file_arrivals: when each CRL among the newest was first told to the
 * object, in milliseconds since the epoch on the object's clock, keyed by
 * issuer and the file's SHA-256. A row is written once and not changed:
 * told again, a file keeps its first time. Every row of `newest_crls` has
 * one. A row is deleted CRL_ARRIVAL_KEPT_MS after its time, unless its CRL
 * is among the newest.
 * The table came after the others, with SCHEMA_VERSION unchanged: an object
 * made without it gets it when it next starts, with the time of that start
 * for the CRLs it holds then.
 *
 * face_permits: only in an environment without the key of the signed
 * permits (face-permits.ts), which keeps nothing of a permit; with the key
 * no row is written, and a card's row is deleted at its next record. The
 * unsigned permit to choose a face that the last
 * card proof of a card gave, if the pages draw that card once the record is
 * applied (it is in their scope and declares an account on their
 * platform), until it expires: the permit's SHA-256,
 * the card (`scope_string`, `scoped_id`) and when it expires
 * (`expires_ms`, milliseconds since the epoch). Nothing else of the permit,
 * and nothing of the request or the device. A card has one row at most:
 * its next record replaces the row, or deletes it when it gives no permit.
 * Expired rows are deleted (the timed work below). The table came after the
 * others, with SCHEMA_VERSION unchanged.
 *
 * permit_records: only in an environment with the key of the signed
 * permits (face-permits.ts). For each card whose last record gave a signed
 * permit, that record: its `seq` and its record hash, by the card's scope
 * and scoped ID. It is what a permit is checked against (`chooseFace`): the
 * rows of `records` are deleted once their log file is in the data bucket,
 * long before a permit expires. Nothing of the permit is in it, and nothing
 * the proof log does not say. A card has one row at most: its next record
 * replaces the row, or deletes it when it gives no signed permit, so a row
 * is always of the card's last record. A rebuild from the proof log does
 * not read or change it. The table came after the others, with
 * SCHEMA_VERSION unchanged.
 *
 * card_faces: the face each card chose (`face`, the code of a face of the
 * list, faces.ts), by its scope and scoped ID; no row for a card that chose
 * none. A face that is unlisted keeps its rows: such a card shows the
 * default face until it is listed again (faces.ts, `shown`). The table came
 * after the others, with SCHEMA_VERSION unchanged.
 */
const encoder = new TextEncoder();
const TABLES: readonly string[] = [
  "CREATE TABLE IF NOT EXISTS redaction_job (id INTEGER PRIMARY KEY CHECK (id = 1), job TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS redaction_file_digest (records_before INTEGER PRIMARY KEY, sha TEXT NOT NULL)",
  `CREATE TABLE IF NOT EXISTS withheld_accounts (
    scope_string TEXT NOT NULL, scoped_id TEXT NOT NULL, platform TEXT NOT NULL, username TEXT NOT NULL,
    seq INTEGER NOT NULL, kind TEXT NOT NULL, commitment TEXT NOT NULL,
    PRIMARY KEY(scope_string, scoped_id, platform, username, seq)
  ) WITHOUT ROWID`,
  "CREATE TABLE IF NOT EXISTS deferred_file_work (id INTEGER PRIMARY KEY CHECK (id = 1), start INTEGER NOT NULL, last INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS unmatched_snapshots (key TEXT PRIMARY KEY, date TEXT NOT NULL) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS missing_redaction_records (seq INTEGER PRIMARY KEY)",
  "CREATE TABLE IF NOT EXISTS deferred_redactions (id INTEGER PRIMARY KEY, job TEXT NOT NULL, seq INTEGER NOT NULL, line TEXT NOT NULL, UNIQUE(job, seq))",
  REDACTION_LINES_TABLE,
  PUBLISHED_REDACTIONS_TABLE,
  REDACTION_SHARDS_TABLE,
  `CREATE TABLE IF NOT EXISTS challenges (
     challenge   TEXT    PRIMARY KEY,
     issued_ms   INTEGER NOT NULL,
     submissions INTEGER NOT NULL DEFAULT 0,
     accepted    INTEGER NOT NULL DEFAULT 0
   ) WITHOUT ROWID`,
  "CREATE INDEX IF NOT EXISTS challenges_issued ON challenges (issued_ms)",
  `CREATE TABLE IF NOT EXISTS records (
     seq         INTEGER PRIMARY KEY,
     line        TEXT    NOT NULL,
     record_hash TEXT    NOT NULL,
     fingerprint TEXT    NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS full_files (
     records_before    INTEGER PRIMARY KEY,
     fingerprint_after TEXT    NOT NULL,
     file_sha256       TEXT    NOT NULL
   )`,
  CARD_TABLE,
  `CREATE TABLE IF NOT EXISTS proof_log (
     id                INTEGER PRIMARY KEY CHECK (id = 1),
     count             INTEGER NOT NULL,
     fingerprint       TEXT    NOT NULL,
     latest_valid_date TEXT,
     rules_version     INTEGER NOT NULL,
     schema_version    INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS newest_crls (
     issuer     TEXT    NOT NULL,
     place      INTEGER NOT NULL,
     root       TEXT    NOT NULL,
     crl_number TEXT    NOT NULL,
     crl_date   TEXT    NOT NULL,
     sha256     TEXT    NOT NULL DEFAULT '',
     PRIMARY KEY (issuer, place)
   ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS crl_tree_pending (
     sha256     TEXT PRIMARY KEY,
     issuer     TEXT NOT NULL,
     crl_number TEXT NOT NULL
   ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS crl_file_arrivals (
     issuer     TEXT    NOT NULL,
     sha256     TEXT    NOT NULL,
     first_ms   INTEGER NOT NULL,
     PRIMARY KEY (issuer, sha256)
   ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS published (
     date        TEXT    PRIMARY KEY,
     count       INTEGER NOT NULL,
     fingerprint TEXT    NOT NULL,
     in_bucket   INTEGER NOT NULL
   ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS publication_intents (
     date TEXT PRIMARY KEY, count INTEGER NOT NULL, fingerprint TEXT NOT NULL, pending INTEGER NOT NULL, state_file TEXT NOT NULL
   ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS first_day (
     id   INTEGER PRIMARY KEY CHECK (id = 1),
     date TEXT    NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS latest_summary_write (
     id INTEGER PRIMARY KEY CHECK (id = 1), count INTEGER NOT NULL, sha TEXT NOT NULL, verified INTEGER NOT NULL, previous_count INTEGER
   )`,
  `CREATE TABLE IF NOT EXISTS summary_written (
     id   INTEGER PRIMARY KEY CHECK (id = 1),
     date TEXT    NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS retries (
     work     TEXT    PRIMARY KEY,
     failures INTEGER NOT NULL,
     again_ms INTEGER NOT NULL
   ) WITHOUT ROWID`,
  // The views (views.ts). They came after the others, with SCHEMA_VERSION unchanged: an object made without them
  // gets them when it next starts, and fills them from its records (the constructor).
  ...VIEW_TABLES,
  // What the last rebuild from the proof log was (rebuild.ts). It came after the others, with SCHEMA_VERSION unchanged.
  REBUILD_STATE_TABLE,
  `CREATE TABLE IF NOT EXISTS face_permits (
     scope_string  TEXT    NOT NULL,
     scoped_id     TEXT    NOT NULL,
     permit_sha256 TEXT    NOT NULL UNIQUE,
     expires_ms    INTEGER NOT NULL,
     PRIMARY KEY (scope_string, scoped_id)
   ) WITHOUT ROWID`,
  "CREATE INDEX IF NOT EXISTS face_permits_expires ON face_permits (expires_ms)",
  `CREATE TABLE IF NOT EXISTS permit_records (
     scope_string TEXT    NOT NULL,
     scoped_id    TEXT    NOT NULL,
     seq          INTEGER NOT NULL UNIQUE,
     record_hash  TEXT    NOT NULL,
     PRIMARY KEY (scope_string, scoped_id)
   )`,
  `CREATE TABLE IF NOT EXISTS card_faces (
     scope_string TEXT NOT NULL,
     scoped_id    TEXT NOT NULL,
     face         TEXT NOT NULL,
     PRIMARY KEY (scope_string, scoped_id)
   ) WITHOUT ROWID`,
  "CREATE INDEX IF NOT EXISTS card_faces_by_face ON card_faces (scope_string, face)",
];

/**
 * The version of the tables above, as this build makes and reads them.
 *
 * **Add one whenever a table that already exists changes**: a column added
 * or removed, a column that comes to mean something else, another primary
 * key. A new table, or a new index, does not change it: the statements
 * above make those on an object that lacks them.
 *
 * An object keeps the version its tables were made by (`proof_log`,
 * `schema_version`) and compares when it starts. If it is not this one, the
 * object reads and writes nothing more: `CREATE TABLE IF NOT EXISTS` left
 * its tables as they were, and this build would read them wrongly. There is
 * no code that carries tables from one version to the next; the way out is
 * a new object (docs/challenge-card-state-settings.md, "兩個版本號").
 *
 * How a table that already exists changes once the proof log can no longer
 * be emptied: docs/challenge-card-state-settings.md, "改已經存在的表".
 *
 * It is not the version of the record rules (`rules_version`,
 * protocol/'s RULES_VERSION), which says what the stored state of the cards
 * was computed by.
 */
export const SCHEMA_VERSION = 1;

/**
 * The message of the error every method throws when the object's tables
 * were made by another SCHEMA_VERSION. The Worker tells this failure from
 * any other by it (api.ts); it is never written anywhere.
 */
export const OTHER_SCHEMA = "the object's tables were made by another SCHEMA_VERSION";

/** What the object throws for what needs the views while they are not at the last record (`#viewsAtLastRecord`). */
export const VIEWS_BEHIND = "the object's views are not at its last record";

/** Why the object does not take a submission: the proof log is paused, or the challenge is not one to submit (docs/api/card-proof.md). */
export type SubmissionRefusal = "paused" | "challenge_unknown" | "challenge_used" | "challenge_attempts";

/** Why the object does not write a record whose proof verified, in the order of docs/api/card-proof.md. */
export type RecordRefusal = "paused" | "challenge_unknown" | "challenge_used" | "crl_stale" | "root" | "date_order" | "empty" | "switch_limit" | "daily_limit" | "account_redacted";

/** What a record that was written did on one platform (docs/api/card-proof.md, `kinds`). */
export type AcceptedKind =
  | { platform: string; kind: Kind; username: string; accountCards: number }
  | { platform: string; kind: "withdraw"; commitment: string; accountCards: null };

/** A record that was written. */
export interface Accepted {
  readonly seq: number;
  readonly recordHash: string;
  /** The card's ordinal, once the record is applied (spec/record-rules.md, "The ordinal"). */
  readonly ordinal: number;
  /** In ascending order of platform; at least one. */
  readonly kinds: readonly AcceptedKind[];
  /**
   * What the page of the card's short ID is drawn from once the record is
   * applied (page-data.ts, `pageCards`), for the version of its link
   * preview (api.ts); null when the record is not in the scope the pages
   * show.
   */
  readonly page: CardsOfShortId | null;
  /**
   * The permit to choose a face (face-permits.ts) this card proof gives, or
   * null for none: the pages do not draw the card once the record is
   * applied (no account on their platform, or another scope).
   */
  readonly facePermit: string | null;
  /** The moment that permit expires, in seconds since the epoch; null with no permit. */
  readonly facePermitExpires: number | null;
}

/** What `accept` answers: the record that was written, or why none was. */
export type AcceptAnswer = { readonly outcome: "written"; readonly record: Accepted } | { readonly outcome: "refused"; readonly code: RecordRefusal };

/** Why a face is not chosen (docs/api/card-proof.md, `card-face`). `permit_card` is an unsigned permit's alone. */
export type FaceChoiceRefusal = "permit_unknown" | "permit_expired" | "permit_card" | "face_unknown" | "not_eligible";

/** A card as a request names it. */
export interface CardNamed {
  readonly scopeString: string;
  readonly scopedId: string;
}

/** What `chooseFace` answers: the page of the card's short ID once the face is chosen, or why it is not. */
export type FaceChoice = { readonly chosen: true; readonly page: CardsOfShortId } | { readonly chosen: false; readonly why: FaceChoiceRefusal };

const refused = (code: RecordRefusal): AcceptAnswer => ({ outcome: "refused", code });

/** What one try of `accept` at a count gives: an answer, or that the count is no longer the one the record's `seq` was taken from. */
type AcceptTry = AcceptAnswer | { readonly outcome: "the count moved" };

/** What `card-state` is answered from. */
export interface CardStateAnswer {
  /** The state of the card as the rules left it, or null if it has no valid record. */
  readonly card: CardState | null;
  /** The card's valid records dated its `lastCardProof`; 0 without one. */
  readonly proofsOnLastDate: number;
  /** The number of records the state was computed at. */
  readonly count: number;
}

/**
 * Something the object does at a time of its own choosing. An object has
 * one alarm (https://developers.cloudflare.com/durable-objects/api/alarms/),
 * so every such piece of work is listed in `timedWork()`: the alarm is
 * always set for the earliest `due()` of them all, and when it rings, each
 * piece that is due runs once. A piece knows nothing of the others.
 */
export interface TimedWork {
  /** When it should next run, in milliseconds since the epoch on the object's clock; null when it has nothing to do. */
  due(): number | null;
  /** Does the work; `time` is the object's clock. Afterwards `due()` is later than `time`, or null. */
  run(time: number): void | Promise<void>;
}

/** The least the alarm waits, so that work that stays due cannot make the alarm spin. */
const MIN_ALARM_WAIT_MS = 1000;

/**
 * How many rows of the card state file are read and written at a time: a
 * row is some 350 bytes with one slot, so a batch is a few hundred
 * kilobytes, however many cards there are.
 */
const CARD_STATE_BATCH = 1000;

/**
 * How many cards of the declaration summary are read and written at a
 * time: a row is some 150 bytes with one account, so a batch is a few
 * hundred kilobytes, however many cards there are.
 */
const SUMMARY_BATCH = 1000;

/** A stream of what `chunks` gives, each chunk read when the stream is pulled for it. */
function streamOf(chunks: AsyncGenerator<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await chunks.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
  });
}

/**
 * The wait after a first failure: a minute. Long enough that a try that
 * writes again is never the second write of an object within a second,
 * which R2 refuses (https://developers.cloudflare.com/r2/platform/limits/).
 */
const FIRST_RETRY_MS = 60 * 1000;
/** The longest wait of moving the full files and of publishing the proof log: an hour, short next to the day a full file and a publication have. */
const LONGEST_RETRY_MS = 60 * 60 * 1000;
/**
 * The longest wait of filling the views: five minutes. While they are
 * behind, the pages and submissions answer 500, and the maintainer who has
 * mended the cause has no way to have them tried at once: this is the
 * longest they then wait. A failure that needs somebody is tried some 288
 * times a day, not 24.
 */
const LONGEST_VIEWS_RETRY_MS = 5 * 60 * 1000;

/**
 * When a piece of timed work that failed is tried again (moving the full
 * files, publishing the proof log, filling the views; each keeps its own): a
 * minute after a first failure, and after each failure in a row that
 * follows it, twice as long as before, up to the piece's longest wait: an
 * hour (1, 2, 4, 8, 16, 32 minutes, then an hour each time), or five
 * minutes for the views (1, 2, 4, then 5 each time). A failure that goes
 * away by itself in a few minutes is over a few minutes later: until the
 * waits reach the longest, the try after it went away comes at most about
 * as long after as it had lasted. One that needs somebody (a file missing
 * from the bucket, a line this build does not read, a fingerprint file
 * that is not the object's) is tried, and has its line, once each longest
 * wait, not every minute. Once the work is done, the next failure waits a
 * minute again.
 *
 * The failures in a row and the time of the next try are a row of the
 * table `retries`, not something in memory: on Cloudflare an object that
 * has nothing to do for some 10 seconds leaves memory, and its alarm
 * starts it again (README.md, "失敗後多久再試"), so in memory every failure
 * would be a first one. An object that starts again waits as the one before
 * it would have.
 */
class Retries {
  readonly #sql: SqlStorage;
  readonly #work: string;
  readonly #longestMs: number;

  constructor(sql: SqlStorage, work: string, longestMs: number) {
    this.#sql = sql;
    this.#work = work;
    this.#longestMs = longestMs;
  }

  /**
   * When the work is tried again, on the object's clock; null when its last
   * try did not fail. Never later than the longest wait from now: a time
   * stored while the clock was ahead is brought back to that, and stored so,
   * so that the work is not held up until the clock reaches it.
   */
  againAt(): number | null {
    const stored = this.#sql.exec<{ again_ms: number }>("SELECT again_ms FROM retries WHERE work = ?", this.#work).toArray()[0]?.again_ms;
    if (stored === undefined) return null;
    const latest = now().getTime() + this.#longestMs;
    if (stored <= latest) return stored;
    this.#sql.exec("UPDATE retries SET again_ms = ? WHERE work = ?", latest, this.#work);
    return latest;
  }

  /** Notes a failure at `time` on the object's clock, and returns the time of the next try. */
  failedAt(time: number): number {
    const failures = (this.#sql.exec<{ failures: number }>("SELECT failures FROM retries WHERE work = ?", this.#work).toArray()[0]?.failures ?? 0) + 1;
    const again = time + Math.min(FIRST_RETRY_MS * 2 ** Math.min(failures - 1, 30), this.#longestMs);
    this.#sql.exec("INSERT OR REPLACE INTO retries (work, failures, again_ms) VALUES (?, ?, ?)", this.#work, failures, again);
    return again;
  }

  /** The work was done: the next failure is a first one, and nothing waits. */
  succeeded(): void {
    this.#sql.exec("DELETE FROM retries WHERE work = ?", this.#work);
  }
}

/**
 * The data bucket's fingerprint file is not the beginning of the one this
 * object would write: it has a line the object does not keep, or one that
 * is not the object's. The object then publishes nothing (`#publish`).
 */
class FingerprintFileDiffers extends Error {}

/** The one line the object writes when something of its own fails: which, and the class of the error. Never the error's message, which may quote what was being handled. */
function logFailure(event: string, e: unknown): void {
  console.error(JSON.stringify({ event, error: e instanceof Error ? e.name : "unknown" }));
}

/**
 * The proof log's Durable Object. (`ProofLog` is this class everywhere in
 * worker/; protocol/'s type of that name, which proof log, is `ProofLogKind`
 * here: settings.ts.)
 */
/** A date the counts' totals give (count-totals.ts), `YYYY-MM-DD`; throws for anything else. */
function totalsDay(through: string): Day {
  const day = parseDay(through);
  if (day === null) throw new Error("totals: not a date");
  return day;
}

export class ProofLog extends DurableObject<Env> {
  /**
   * The settings the object started with. This and the other `protected`
   * members below (`challengeRandom`, `hashOf`, `ruleState`,
   * `keepRuleState`, `timedWork`, `setAlarmForTimedWork`, `bucket`, `viewsFilling`) are `protected`
   * and not private for one reader: the object of the test build
   * (README.md, "三樣不是設定值的東西"), the only class that extends this
   * one. Nothing else overrides or calls them from outside this file.
   */
  protected readonly settings: ProofLogSettings;
  /**
   * The key the permits to choose a face are signed with, or null when the
   * environment has none (face-permits.ts). Read when the object starts, as
   * the settings are: on Cloudflare a changed secret is a new version of the
   * Worker, and the object starts again with it. It goes nowhere but into
   * the HMAC: no log line, no answer and no stored row has it.
   */
  readonly #facePermitKey: string | null;
  /** Whether the object's tables were made by this build's SCHEMA_VERSION. */
  readonly #tablesAreThisVersion: boolean;
  /**
   * Whether the stored state of the cards was computed by another version
   * of the record rules than this build's (spec/record-rules.md, "The
   * version number"). The object then issues no challenge and takes no
   * submission, so that no record is written from a state the rules of this
   * build did not leave; everything else goes on. A rebuild from the proof
   * log that ends with a swap leaves a state this build's rules computed,
   * and makes this false (`#rebuild`).
   */
  #paused: boolean;
  /**
   * Whether the settings name another object than this one: the object of a
   * test log that was cleared (README.md, "清空測試的證明紀錄"). No request
   * reaches it any more, but it is not deleted, and its alarm was set when
   * it still was the proof log's. It shares the data bucket with the object
   * that took its place, so it does no timed work and asks for no further
   * alarm: it would publish its proof log over the new one's.
   */
  readonly #replaced: boolean;
  /**
   * Whether the views the pages read (views.ts) reflect every record, as
   * the object found or made them when it started. When they do not, a page
   * would show a proof log that is not this one (no card at all, or a card as
   * not found), and a record could not be written with its change to them:
   * the pages' reads and a submission then throw `VIEWS_BEHIND`, which the
   * Worker answers as its own failure. Challenges, card states and the CRL
   * archive do not read the views and go on. It is decided when the object
   * starts, and becomes true once more only when views that were behind
   * are filled (`#fillViews`), at the start or at a later try; the next
   * start decides again.
   */
  #viewsAtLastRecord: boolean;
  /**
   * The last filling of views that were behind: the one begun when the
   * object started, or a later try of it. It ends when they are filled or
   * could not be, and never fails. Already ended for an object that found
   * its views at the last record. `protected` so that the test build can
   * wait for it; nothing else reads it from outside this file.
   */
  protected viewsFilling: Promise<void>;
  #startingRebuild?: Promise<boolean | void>;
  /** The failures in a row of filling the views, and when they are tried again. */
  readonly #fillRetries = new Retries(this.ctx.storage.sql, "views", LONGEST_VIEWS_RETRY_MS);
  /** Whether a filling of the views is going on: no other is begun meanwhile. Kept in memory, as the filling is. */
  #filling = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Before anything is read or written: with settings that do not fit each
    // other (settings.ts) the object does not start. The Worker reads the
    // same settings before it asks the object, so it does not get this far.
    this.settings = proofLogSettingsOf(env);
    this.#facePermitKey = facePermitKeyOf(env);
    this.#replaced = !ctx.id.equals(env.PROOF_LOG.idFromName(env.PROOF_LOG_OBJECT_NAME));
    // One line each time such an object starts. That is once after the deploy that replaced it, when the alarm it
    // had set rings; an object that is the proof log's and says this at every start has the comparison wrong.
    if (this.#replaced) console.log(JSON.stringify({ event: "proof_log_object_replaced", object: ctx.id.name ?? null }));
    const sql = ctx.storage.sql;
    for (const statement of TABLES) sql.exec(statement);
    // A new proof log: no record, a state computed by the rules of this build,
    // tables made by this build. On an object that has the row this changes
    // nothing: neither version is ever brought up to the build's here.
    sql.exec(
      "INSERT OR IGNORE INTO proof_log (id, count, fingerprint, latest_valid_date, rules_version, schema_version) VALUES (1, 0, ?, NULL, ?, ?)",
      EMPTY_FINGERPRINT,
      RULES_VERSION,
      SCHEMA_VERSION,
    );
    const { schema_version, rules_version } = sql.exec<{ schema_version: number; rules_version: number }>("SELECT schema_version, rules_version FROM proof_log WHERE id = 1").one();
    this.#tablesAreThisVersion = schema_version === SCHEMA_VERSION;
    // What an object of an earlier build kept and this one does not (retired-tables.ts). Not on an object whose
    // tables are of another version: nothing of it is read or written.
    if (this.#tablesAreThisVersion) dropRetiredTables(sql);
    this.#paused = rules_version !== RULES_VERSION || sql.exec("SELECT 1 FROM missing_redaction_records").toArray().length > 0;
    // Views that are not at the last record are written again from the records: an object that has records
    // from before it had the views, or whose views were cleared. Not while the proof log is paused: the stored
    // records were then taken by other rules than the ones this build would compute their kinds by.
    // A filling that failed is not begun again before its wait is over (`Retries`), also when the object started
    // again in between: on Cloudflare that is every time the object has had nothing to do for some seconds. The alarm
    // begins it then (`#viewsBehind`).
    // Views filled before they had the ordinals (views.ts, `view_ordinals`) are filled again too, unless the proof
    // log is paused: it fills nothing then, and every page but that of a card reads no ordinal, so they go on.
    this.#viewsAtLastRecord = this.#tablesAreThisVersion && viewSeq(sql) === this.#proofLogRow().count && (this.#paused || !ordinalsOwed(sql));
    const fillOwed = this.#tablesAreThisVersion && !this.#viewsAtLastRecord && !this.#paused;
    const fillAgainAt = fillOwed ? this.#fillRetries.againAt() : null;
    this.viewsFilling = fillOwed && (fillAgainAt === null || fillAgainAt <= now().getTime()) ? this.#fillViews() : Promise.resolve();
    ctx.waitUntil(this.viewsFilling);
    if (this.#tablesAreThisVersion) {
      // A paused proof log neither fills its views nor is published: failures of those from before it was paused are
      // not counted on once it no longer is.
      if (this.#paused) sql.exec("DELETE FROM retries WHERE work IN ('views', 'publication', 'summary', 'face-map')");
      dropFaceMap(sql); // A previous attempt may have been interrupted.
      // The proof log is published from the date after this one on (`#dailyPublication`); on an object that has the row this changes nothing.
      sql.exec("INSERT OR IGNORE INTO first_day (id, date) VALUES (1, ?)", formatDay(taiwanDay(now().getTime())));
      this.ctx.storage.transactionSync(() => {
        if (sql.exec("SELECT 1 FROM pragma_table_info('newest_crls') WHERE name = 'sha256'").toArray().length === 0) {
          sql.exec("ALTER TABLE newest_crls ADD COLUMN sha256 TEXT NOT NULL DEFAULT ''");
          // The previous build saved the newest digest separately when it wrote the snapshot.
          for (const issuer of ISSUER_NAMES) {
            const latest = this.#latestCrlOrder(issuer);
            if (latest) sql.exec("UPDATE newest_crls SET sha256 = ? WHERE issuer = ? AND place = 0 AND crl_number = ?", latest.sha256, issuer, latest.crlNumber);
          }
        }
        // Roots kept by a pre-Spartan2 Worker must be rebuilt from the archive.
        if (ctx.storage.kv.get("crl-tree") !== CRL_TREE_ID) {
          sql.exec("DELETE FROM newest_crls");
          sql.exec("DELETE FROM crl_file_arrivals");
          ctx.storage.kv.put("crl-tree", CRL_TREE_ID);
        }
        // Legacy timestamps keyed by root cannot be attributed to a file. Count an untracked CRL
        // as first told now so an in-flight card proof can still use the second newest root.
        sql.exec("INSERT OR IGNORE INTO crl_file_arrivals (issuer, sha256, first_ms) SELECT issuer, sha256, ? FROM newest_crls", now().getTime());
      });
      // An object that starts has its alarm set, once the constructor has returned (`timedWork` is a subclass's to
      // override): the daily publication is due at a time of day, whether or not anything is asked of the object.
      ctx.waitUntil(Promise.resolve().then(() => this.#setAlarmWithoutFailing()));
      // A rebuild from the proof log the maintainer asks for by a name this object has made none for (settings.ts,
      // `rebuildName`), and only while the maintainer has stopped taking card proofs: begun once the constructor has
      // returned (`bucket` is a subclass's to override). It is the object's start that looks: on Cloudflare a changed
      // setting is a new version of the Worker, and the object starts again with it.
      const { rebuildName, cardProofsPauseReason } = this.settings;
      if (rebuildName !== null && !this.#replaced) {
        if (cardProofsPauseReason !== null) {
          this.#startingRebuild = Promise.resolve().then(() => this.beginRebuild(rebuildName)).catch((e: unknown) => logFailure("rebuild_not_begun", e));
          ctx.waitUntil(this.#startingRebuild);
        } else if (rebuildProgress(sql)?.token !== rebuildName) console.log(JSON.stringify({ event: "rebuild_not_begun", reason: "card proofs are not stopped" }));
      }
    }
  }

  /**
   * Clears the views and writes them again from every record of the
   * proof log, in the order of `seq`: the full log files in the data
   * bucket, each checked against the SHA-256 it was written with, then the
   * records this object keeps.
   *
   * - An object that keeps all its records does this in one transaction and
   *   without waiting for anything: it is done before the constructor
   *   returns, and a failure leaves the views as they were.
   * - With log files in the bucket it reads them one at a time and
   *   writes each in a transaction of its own, so the views are behind
   *   while it runs and stay behind if it breaks off: until it ends well,
   *   what needs the views throws `VIEWS_BEHIND`. The object answers
   *   meanwhile. It is not held back with `blockConcurrencyWhile`: an
   *   object is reset when that takes more than 30 seconds (README.md,
   *   "頁面用的衍生表", has the sentence of Cloudflare's documentation),
   *   and this takes longer the more files the proof log has.
   *
   * It can fail: the bucket does not answer, or does not have a file as it
   * was written; a line this build does not read, a record its rules do
   * not take. The object runs all the same, with views it does not use;
   * one line says so, and it is tried again a minute later, then after
   * longer waits while it keeps failing (`#viewsBehind`, `Retries`): a
   * bucket that did not answer may answer then. An object that starts
   * again while a wait is not over waits for it too.
   * What is wrong with the records or the build fails again each time,
   * with its line. It never throws.
   */
  async #fillViews(): Promise<void> {
    const sql = this.ctx.storage.sql;
    const { kind, platforms } = this.settings;
    const cards: CardsSoFar = new Map();
    this.#filling = true;
    try {
      const files = sql.exec<{ records_before: number; file_sha256: string }>("SELECT records_before, file_sha256 FROM full_files ORDER BY records_before").toArray();
      const history = localHistory(sql);
      if (files.length === 0) {
        this.ctx.storage.transactionSync(() => {
          clearViews(sql);
          writeViewsOf(sql, kind, platforms, cards, storedLines(sql), history);
        });
      } else {
        this.ctx.storage.transactionSync(() => clearViews(sql));
        // The bucket is asked for once the constructor has returned: `bucket` is a subclass's to override, and
        // an object of a subclass is not whole before that.
        await Promise.resolve();
        for (const [i, file] of files.entries()) {
          if (file.records_before !== i * LINES_PER_FILE) throw new Error("the full files are not one after the other");
          const lines = await readFullFile(this.bucket(), file.records_before, file.file_sha256);
          this.ctx.storage.transactionSync(() => writeViewsOf(sql, kind, platforms, cards, lines.map((line, n) => ({ seq: file.records_before + n + 1, line })), history));
        }
        // Nothing waits from here on: the records this object keeps are the ones after the last file read.
        this.ctx.storage.transactionSync(() => writeViewsOf(sql, kind, platforms, cards, storedLines(sql), history));
      }
      if (viewSeq(sql) !== this.#proofLogRow().count) throw new Error("the views are not at the last record after they were filled");
      this.#viewsAtLastRecord = true;
      this.#fillRetries.succeeded();
    } catch (e) {
      logFailure("views_not_filled", e);
      this.#fillRetries.failedAt(now().getTime());
      this.#filling = false;
      // The alarm for the next try. A filling that failed before it waited for anything is still inside the
      // constructor, and the alarm is set once that has returned, for the same reason as above (`timedWork`).
      await Promise.resolve();
      await this.#setAlarmWithoutFailing();
    } finally {
      this.#filling = false;
    }
  }

  /**
   * Filling views that could not be filled, again: due after the wait of
   * the failures in a row so far (`Retries`), a minute after the first;
   * not while a filling goes on, while the proof log is paused, or once the
   * views are filled. No move of full files goes on
   * meanwhile: both are pieces of the alarm's work, which runs one piece
   * after the other.
   */
  #viewsBehind: TimedWork = {
    due: () => (this.#viewsAtLastRecord || this.#paused || this.#filling ? null : this.#fillRetries.againAt()),
    run: async () => {
      this.viewsFilling = this.#fillViews();
      await this.viewsFilling;
    },
  };

  /** For a method about to read the views, or to write a record with them: throws if they are not at the last record. */
  #checkViews(): void {
    this.#checkTables();
    if (!this.#viewsAtLastRecord) throw new Error(VIEWS_BEHIND);
  }

  /** For a method about to read or write the tables: throws if they were made by another SCHEMA_VERSION. */
  #checkTables(): void {
    if (!this.#tablesAreThisVersion) throw new Error(OTHER_SCHEMA);
  }

  /**
   * Issues a challenge (spec/challenge.md): today's date in Taiwan at this
   * moment and 16 random bytes. It is stored with the time before it is
   * given out, so a challenge anybody holds is one this object knows. None
   * is issued while the proof log is paused: the challenge is then null.
   */
  async issueChallenge(): Promise<{ challenge: string | null }> {
    this.#checkTables();
    if (this.#paused || this.#rebuilding()) return { challenge: null };
    const issued = now().getTime();
    const challenge = `${formatDay(taiwanDay(issued))}.${encodeBase32(this.challengeRandom())}`;
    // A date outside 2000 to 2049 is not a challenge.
    if (parseChallenge(challenge) === null) throw new Error("the date is not one a challenge can have");
    this.ctx.storage.sql.exec("INSERT INTO challenges (challenge, issued_ms) VALUES (?, ?)", challenge, issued);
    await this.setAlarmForTimedWork();
    return { challenge };
  }

  /** The 16 random bytes of a new challenge. `protected` so that the test build can choose them, by overriding this; nothing else does. */
  protected challengeRandom(): Uint8Array {
    return crypto.getRandomValues(new Uint8Array(16));
  }

  /** For the timing log of the test site: whether a verifier's object shares this one's isolate. */
  isolate(): string {
    return isolateName();
  }

  /**
   * Counts one submission of a challenge, before its proof is verified, and
   * says whether the submission goes on. In the order of
   * docs/api/card-proof.md: a challenge this object did not issue, or issued
   * 10 minutes ago or more, is `challenge_unknown`; one a record was written
   * for is `challenge_used`, and is not counted; the sixth submission and
   * every later one is `challenge_attempts`.
   */
  beginSubmission(challenge: string): "ok" | SubmissionRefusal {
    this.#checkTables();
    if (this.#paused || this.#rebuilding()) return "paused";
    // Before the submission is counted: a record could not be written, and the challenge stays as it was.
    this.#checkViews();
    return this.#countSubmission(challenge);
  }

  /** Counts one submission of a challenge that can be submitted; says why for one that cannot. */
  #countSubmission(challenge: string): "ok" | Exclude<SubmissionRefusal, "paused"> {
    const sql = this.ctx.storage.sql;
    const row = this.#challenge(challenge);
    if (row === null) return "challenge_unknown";
    if (row.accepted) return "challenge_used";
    sql.exec("UPDATE challenges SET submissions = submissions + 1 WHERE challenge = ?", challenge);
    return row.submissions + 1 > MAX_SUBMISSIONS ? "challenge_attempts" : "ok";
  }

  /** The row of a challenge that has not expired at this moment, or null: not issued here, expired, or already deleted. */
  #challenge(challenge: string): { issuedMs: number; submissions: number; accepted: boolean } | null {
    const row = this.ctx.storage.sql.exec<{ issued_ms: number; submissions: number; accepted: number }>("SELECT issued_ms, submissions, accepted FROM challenges WHERE challenge = ?", challenge).toArray()[0];
    if (row === undefined || now().getTime() - row.issued_ms >= CHALLENGE_LIFETIME_MS) return null;
    return { issuedMs: row.issued_ms, submissions: row.submissions, accepted: row.accepted !== 0 };
  }

  /**
   * Writes a record whose proof the Worker verified, if it is one to write.
   * `fields` are the record's fields except `seq`, each in its format. In
   * the order of docs/api/card-proof.md: the challenge again (a record may
   * have been written for it, or it may have expired, while the proof was
   * being verified); the back end's rule on `smt_root`; the record rules.
   *
   * The record's `seq` is the count of records plus one, and its hash needs
   * the `seq`. Hashing gives way to other requests, so the hash is computed
   * for the count as it is, and everything else, from the checks to the
   * write, then runs without giving way, and only if the count is still
   * that one; otherwise it starts over. So no two records get the same
   * `seq`, and each is checked against the state the one before it left.
   *
   * The permit to choose a face the record gives, if it gives one, is made
   * before, for the same reason: its SHA-256 gives way too, and so does the
   * HMAC of a signed one, which is over the record's `seq` and hash and so
   * made for each count tried.
   */
  async accept(fields: RecordFields): Promise<AcceptAnswer> {
    this.#checkTables();
    if (this.#paused || this.#rebuilding()) return refused("paused");
    this.#checkViews();
    const nowMs = now().getTime();
    const key = this.#facePermitKey;
    const unsigned = key === null ? await newFacePermit(nowMs) : null;
    // What `#acceptAt` requires of the challenge; a record without it gets no further there, and any permit will do.
    const date = parseChallenge(fields.challenge);
    for (;;) {
      const { count, fingerprint } = this.#proofLogRow();
      const record: ProofLogRecord = { ...fields, seq: count + 1 };
      const hash = await this.hashOf(record);
      const permit =
        unsigned ??
        (await signFacePermit(key!, { log: this.settings.kind, scopeString: record.scopeString, scopedId: record.scopedId, seq: record.seq, recordHash: hash, issued: Math.floor(nowMs / 1000), expires: signedPermitExpires(date ?? taiwanDay(nowMs)) }));
      const answer = this.#acceptAt(record, hash, await nextFingerprint(fingerprint, hash), permit);
      if (answer.outcome === "the count moved") continue;
      // The record that fills a log file: the file is due for the data bucket (`#fullFiles`); an unsigned permit is due
      // to be deleted when it expires (`#expiredFacePermits`). The record is written whatever becomes of that, so its
      // answer waits for the alarm to be set and for nothing more.
      if (answer.outcome === "written" && (answer.record.seq % LINES_PER_FILE === 0 || (unsigned !== null && answer.record.facePermit !== null))) await this.#setAlarmWithoutFailing();
      return answer;
    }
  }

  /**
   * Sets the alarm without ever failing what asked for it: a record that
   * is in the proof log by then, a filling of the views that has ended. An
   * alarm that could not be set is set by whatever next sets it (the next
   * challenge).
   */
  async #setAlarmWithoutFailing(): Promise<void> {
    try {
      await this.setAlarmForTimedWork();
    } catch (e) {
      logFailure("alarm_not_set", e);
    }
  }

  /**
   * The record hash of a record (protocol/, recordHash). A method of its
   * own for the test build alone, whose object overrides it to wait before
   * the hash, so that other requests run in between, which is what the
   * check of the count in `accept` is for. Nothing else overrides or calls
   * it.
   */
  protected hashOf(record: ProofLogRecord): Promise<string> {
    return recordHash(record);
  }

  #proofLogRow(): { count: number; fingerprint: string } {
    return this.ctx.storage.sql.exec<{ count: number; fingerprint: string }>("SELECT count, fingerprint FROM proof_log WHERE id = 1").one();
  }

  /**
   * The checks and the write of `accept`, for a record whose `seq`, hash and
   * proof log fingerprint were computed at a count of `record.seq − 1`. Nothing
   * here waits, so no other request runs in between.
   *
   * Everything that can fail once the rules accepted the record is inside
   * the transaction, the answer included: a record is never written
   * without its answer, and nothing after the transaction can fail.
   */
  #acceptAt(record: ProofLogRecord, hash: string, fingerprint: string, permit: FacePermit): AcceptTry {
    const sql = this.ctx.storage.sql;
    // A rebuild may have begun while the record was hashed: it reads the records as they are, and none is added under it.
    if (this.#paused || this.#rebuilding()) return refused("paused");
    if (this.#proofLogRow().count !== record.seq - 1) return { outcome: "the count moved" };
    const { kind, platforms } = this.settings;
    const date = parseChallenge(record.challenge);
    if (date === null || (record.issuer !== "G2" && record.issuer !== "G3")) throw new Error("the record's fields are not in their formats");

    // The challenge, at this moment.
    const challenge = this.#challenge(record.challenge);
    if (challenge === null) return refused("challenge_unknown");
    if (challenge.accepted) return refused("challenge_used");

    // The back end's rule on the root. The record rules get the date of each of the two with that root, as anyone
    // re-verifying finds them in the archive: two CRLs with one root list the same cards, so the second's date
    // lets nothing more through.
    const crlDates = this.#crlDatesOf(record.issuer, record.smtRoot, challenge.issuedMs);
    if (typeof crlDates === "string") return refused(crlDates);

    const pending = this.#pendingRedaction();
    for (const account of record.accounts) {
      if (!("username" in account)) continue;
      const target = { scopeString: record.scopeString, scopedId: record.scopedId, platform: account.platform, username: account.username };
      if ((pending && sameTarget(pending.target, target)) || sql.exec(
        "SELECT 1 FROM withheld_accounts WHERE scope_string = ? AND scoped_id = ? AND platform = ? AND username = ? LIMIT 1",
        target.scopeString, target.scopedId, target.platform, target.username,
      ).toArray().length) return refused("account_redacted");
    }

    // The record rules, on the state this object keeps.
    const { card: before, proofsOnLastDate, latestValidDate } = this.ruleState(record.scopeString, record.scopedId);
    const outcome = applyRecord({ platforms, record: { accounts: record.accounts, date, verifies: true }, card: before, latestValidDate, challengeUsed: challenge.accepted, crlDates });
    if (!outcome.result.valid) {
      const { reason } = outcome.result;
      // The Worker verified the proof, and the challenge was looked at above.
      if (reason === "proof" || reason === "challenge_reused") throw new Error("the record rules refused what was already checked");
      return refused(reason);
    }
    const { kinds } = outcome.result;

    // The back end's limit of records a card a date (settings.ts, `dailyLimit`). Check 4 made the date no earlier
    // than the card's last card proof.
    const onDate = recordsOnDate(before.lastCardProof, proofsOnLastDate, date);
    if (onDate >= this.settings.dailyLimit) return refused("daily_limit");

    // The line as anyone reading the log file will check it (spec/record.md, "Check a line").
    const line = recordLine(record);
    if (readRecordLine(kind, line) === null) throw new Error("the record's line is not a well-formed line of the proof log");

    // The account of each kind: the one the list has for the platform, or for `withdraw` the one the slot had.
    const accounts = kinds.map(({ platform, kind: what }) => {
      const entry = record.accounts.find(a => a.platform === platform);
      const username = what === "withdraw" ? before.slots.get(platform)?.current : entry && "username" in entry ? entry.username : null;
      if (typeof username === "string") return { platform, kind: what, username };
      if (what === "withdraw" && username) return { platform, kind: what, commitment: username.commitment } as const;
      throw new Error("a kind without an account");
    });

    // What the record changes in the views, from the states the rules read and left.
    const view = viewOf(record, date, kinds, before, outcome.card);

    // A permit to choose a face, for a card the pages draw: one of their scope with an account on their platform
    // (#900, 許可; pages/proof.ts). It ends the card's permit before either way: the row it was checked against,
    // of `face_permits` or of `permit_records`, is replaced or deleted below.
    const inPagesScope = record.scopeString === scopeOf(kind);
    const givesPermit = inPagesScope && (outcome.card.slots.get(PAGES_PLATFORM)?.current ?? null) !== null;

    // One transaction: the record with its `seq`, the card's state, the proof log's row, the views, the challenge. The
    // answer counts the cards of each account, and reads the card's ordinal, in the views the record leaves, so it is
    // made in the transaction too: if anything fails, nothing of the record is written.
    const written = this.ctx.storage.transactionSync((): Accepted => {
      sql.exec("INSERT INTO records (seq, line, record_hash, fingerprint) VALUES (?, ?, ?, ?)", record.seq, line, hash, fingerprint);
      this.keepRuleState(record.scopeString, record.scopedId, outcome.card, onDate + 1, record.seq, outcome.latestValidDate);
      sql.exec("UPDATE proof_log SET count = ?, fingerprint = ? WHERE id = 1", record.seq, fingerprint);
      writeView(sql, view);
      sql.exec("UPDATE challenges SET accepted = 1 WHERE challenge = ?", record.challenge);
      if (givesPermit && permit.sha256 !== null) sql.exec("INSERT OR REPLACE INTO face_permits (scope_string, scoped_id, permit_sha256, expires_ms) VALUES (?, ?, ?, ?)", record.scopeString, record.scopedId, permit.sha256, permit.expiresMs);
      else sql.exec("DELETE FROM face_permits WHERE scope_string = ? AND scoped_id = ?", record.scopeString, record.scopedId);
      if (givesPermit && permit.sha256 === null) sql.exec("INSERT OR REPLACE INTO permit_records (scope_string, scoped_id, seq, record_hash) VALUES (?, ?, ?, ?)", record.scopeString, record.scopedId, record.seq, hash);
      else sql.exec("DELETE FROM permit_records WHERE scope_string = ? AND scoped_id = ?", record.scopeString, record.scopedId);
      return {
        seq: record.seq,
        recordHash: hash,
        ordinal: ordinalOf(sql, record.scopeString, record.scopedId),
        kinds: accounts.map((a): AcceptedKind => typeof a.username === "string"
          ? { platform: a.platform, kind: a.kind, username: a.username, accountCards: this.accountCards(record.scopeString, a.platform, a.username) }
          : { platform: a.platform, kind: a.kind, commitment: a.commitment, accountCards: null }),
        // As pageCards reads it, in the views the record leaves.
        page: inPagesScope ? this.#cardsOfShortId(shortId(record.scopedId)) : null,
        facePermit: givesPermit ? permit.permit : null,
        facePermitExpires: givesPermit ? permit.expiresMs / 1000 : null,
      };
    });
    return { outcome: "written", record: written };
  }

  /**
   * The back end's rule on the root of a record of `issuer`
   * whose challenge was issued at `issuedMs`, at this moment: the newest CRL
   * of the issuer, at most 3 days old (`crl_stale` otherwise); the second
   * newest only for a challenge issued before the newest was first told, or
   * at most CRL_SWITCH_GRACE_MS after (`root` for any other root). For a
   * root it takes, the CRL dates of the newest CRLs with that root.
   */
  #crlDatesOf(issuer: IssuerName, smtRoot: string, issuedMs: number): Day[] | "crl_stale" | "root" {
    const known = this.newestCrls()[issuer];
    const newest = known.map((crl) => ({ root: crl.root, date: crlDay(crl.crlDate) }));
    const pending = this.ctx.storage.sql.exec("SELECT 1 FROM crl_tree_pending WHERE issuer = ? LIMIT 1", issuer).toArray().length > 0;
    if (pending || newest.length === 0 || taiwanDay(now().getTime()) > newest[0]!.date + CRL_MAX_AGE_DAYS) return "crl_stale";
    const secondNewestUntilMs = this.#firstTold(issuer, known[0]!) + CRL_SWITCH_GRACE_MS;
    const acceptable = issuedMs <= secondNewestUntilMs ? newest : newest.slice(0, 1);
    if (!acceptable.some((crl) => crl.root === smtRoot)) return "root";
    return newest.filter((crl) => crl.root === smtRoot).map((crl) => crl.date);
  }

  /**
   * What the record rules read of this proof log besides the record itself
   * (protocol/, applyRecord): the state of the record's card, the empty
   * state for a card without a valid record, and the latest date among the
   * valid records; and what the back end's daily limit reads, the card's
   * valid records dated its last card proof.
   *
   * `protected`, like `keepRuleState`, so that the test build runs the
   * record rules on the stored state through the same reading and writing
   * (its `testApplyRuleEvent` calls both). Neither is overridden.
   */
  protected ruleState(scopeString: string, scopedId: string): { card: CardState; proofsOnLastDate: number; latestValidDate: Day | null } {
    const { platforms } = this.settings;
    const { latest_valid_date } = this.ctx.storage.sql.exec<{ latest_valid_date: string | null }>("SELECT latest_valid_date FROM proof_log WHERE id = 1").one();
    const latestValidDate = latest_valid_date === null ? null : parseDay(latest_valid_date);
    if (latest_valid_date !== null && latestValidDate === null) throw new Error("proof log: latest_valid_date is not a date");
    const stored = readCard(this.ctx.storage.sql, platforms, scopeString, scopedId);
    return { card: stored?.card ?? newCard(platforms), proofsOnLastDate: stored?.proofsOnLastDate ?? 0, latestValidDate };
  }

  /**
   * Keeps what the record rules left after a valid record, `seq` being that record's: the state of its card, with
   * its valid records dated its last card proof, and the latest valid date.
   */
  protected keepRuleState(scopeString: string, scopedId: string, card: CardState, proofsOnLastDate: number, seq: number, latestValidDate: Day | null): void {
    writeCard(this.ctx.storage.sql, scopeString, scopedId, card, proofsOnLastDate, seq);
    this.ctx.storage.sql.exec("UPDATE proof_log SET latest_valid_date = ? WHERE id = 1", latestValidDate === null ? null : formatDay(latestValidDate));
  }

  /**
   * The home page's two numbers for a platform, in the proof log's open scope,
   * on today's date in Taiwan (page-data.ts, `PageData`).
   */
  pageCounts(platform: string): Counts {
    this.#checkViews();
    return counts(this.ctx.storage.sql, scopeOf(this.settings.kind), platform, taiwanDay(now().getTime()));
  }

  /** Withdrawals do not free an ordinal. Do not advertise unused places while ordinals are missing. */
  lastOrdinal(): number {
    this.#checkViews();
    const sql = this.ctx.storage.sql;
    if (ordinalsOwed(sql)) throw new Error(VIEWS_BEHIND);
    return sql.exec<{ last: number }>("SELECT COALESCE(MAX(ordinal), 0) AS last FROM view_ordinals").one().last;
  }

  /** The cards of a short ID in the proof log's open scope, and today's date in Taiwan (page-data.ts, `PageData`). */
  pageCards(shortId: string): CardsOfShortId {
    this.#checkViews();
    return this.#cardsOfShortId(shortId);
  }

  /** What `pageCards` answers, read from the views as they are: the page of a card, and the version of its preview in a record's answer (api.ts). */
  #cardsOfShortId(short: string): CardsOfShortId {
    return { today: taiwanDay(now().getTime()), cards: cardsOfShortId(this.ctx.storage.sql, scopeOf(this.settings.kind), short) };
  }

  /** Whether the current account index contains this declaration in the open scope. */
  hasCurrentAccount(platform: string, username: string): boolean {
    this.#checkViews();
    return this.ctx.storage.sql.exec(
      "SELECT 1 FROM view_slots WHERE scope_string = ? AND platform = ? AND current = ? LIMIT 1",
      scopeOf(this.settings.kind), platform, username,
    ).toArray().length !== 0;
  }

  /** The cards that give their place on a platform to this username now, in the proof log's open scope, and today's date in Taiwan (page-data.ts, `PageData`). */
  pageAccount(platform: string, username: string, withOrdinals = false): CardsOfAccount {
    this.#checkViews();
    return { today: taiwanDay(now().getTime()), cards: cardsOfAccount(this.ctx.storage.sql, scopeOf(this.settings.kind), platform, username, withOrdinals) };
  }

  /** The current declarations of these Threads accounts, for the maintainers' display count. */
  currentThreadsDeclarations(usernames: readonly string[]): { scopedId: string; username: string }[] {
    this.#checkViews();
    const sql = this.ctx.storage.sql;
    const scope = scopeOf(this.settings.kind);
    return usernames.flatMap((username) =>
      cardsOfAccount(sql, scope, "threads", username).map(({ scopedId }) => ({ scopedId, username })),
    );
  }

  /** The home page's two numbers and at most `n` of the latest valid records on a platform, before the `seq` `before`, read at once, in the proof log's open scope (page-data.ts, `PageData`). */
  pageLogPart(platform: string, before: number | null, n: number): LogPart {
    this.#checkViews();
    const scope = scopeOf(this.settings.kind);
    return { counts: counts(this.ctx.storage.sql, scope, platform, taiwanDay(now().getTime())), rows: logRows(this.ctx.storage.sql, scope, platform, before, n) };
  }

  /**
   * For the counts' totals (count-totals.ts, `TotalsProofLog`): of these
   * short IDs, those of a card of the open scope whose first valid record is
   * dated `through` (`YYYY-MM-DD`, Taiwan's date) or before. One index
   * (`view_cards_short_id`) for each.
   */
  totalsKnownShortIds(shortIds: readonly string[], through: string): string[] {
    this.#checkViews();
    const day = totalsDay(through);
    const scope = scopeOf(this.settings.kind);
    return shortIds.filter(
      (id) => this.ctx.storage.sql.exec("SELECT 1 FROM view_cards INDEXED BY view_cards_short_id WHERE scope_string = ? AND short_id = ? AND first_date <= ? LIMIT 1", scope, id, day).toArray().length > 0,
    );
  }

  /** For the counts' totals: how many short IDs have a card of the open scope whose first valid record is dated `through` or before. */
  totalsShortIdsThrough(through: string): number {
    this.#checkViews();
    const day = totalsDay(through);
    return this.ctx.storage.sql.exec<{ n: number }>("SELECT COUNT(DISTINCT short_id) AS n FROM view_cards WHERE scope_string = ? AND first_date <= ?", scopeOf(this.settings.kind), day).one().n;
  }

  /** For the counts' totals: the scoped ID of the record of each seq; none for a seq the proof log does not have. */
  totalsScopedIds(seqs: readonly number[]): { seq: number; scopedId: string }[] {
    this.#checkTables();
    const out: { seq: number; scopedId: string }[] = [];
    for (const seq of seqs) {
      const row = this.ctx.storage.sql.exec<{ line: string }>("SELECT line FROM records WHERE seq = ?", seq).toArray()[0];
      const record = row === undefined ? null : readRecordLine(this.settings.kind, row.line);
      if (record !== null) out.push({ seq, scopedId: record.scopedId });
    }
    return out;
  }

  /**
   * The number of cards of a scope that give their place on a platform to
   * this username now, counted in the views (views.ts, `accountCards`): one
   * index, and no card's stored state is read.
   *
   * `protected`, like `ruleState`, so that the test build counts the cards
   * of each account with this same query when it compares the stored state
   * with Go's prooflog/ (its `testRuleState`). It is not overridden.
   */
  protected accountCards(scopeString: string, platform: string, username: string): number {
    return accountCards(this.ctx.storage.sql, scopeString, platform, username);
  }

  /**
   * Chooses the face `face` with a permit a card's last card proof gave
   * (docs/api/card-proof.md, `card-face`): from then on the card is drawn
   * with it (`pageFace`). `card` is the card the request names, or null when
   * it names none, which only a signed permit allows. `availability` says
   * which cards may choose the face (faces.ts, `choosable`): a face whose
   * offering is stopped only the card that has it now, so that the same
   * request sent again is taken; once the card changed, it is not. The card
   * can choose again while the permit is accepted. Nothing of the proof log
   * changes.
   *
   * With the key (face-permits.ts) only a signed permit is taken, and the
   * card is the one of the record the permit names. In order:
   * `permit_unknown` for a text not in the format, for a `seq` that is not
   * of the last record of a card that gave a signed permit
   * (`permit_records`), for a request that names another card than that
   * record's, and for an HMAC that does not verify under the key the object
   * has; so whoever holds no permit this key signed is answered
   * `permit_unknown` and nothing else. Then `permit_expired` when its moment
   * has come; `permit_unknown` when the card's last record is no longer
   * that one, having changed while the HMAC was computed;
   * `face_unknown` for a face the card may not choose.
   *
   * Without the key only an unsigned permit is taken, of a request that
   * names its card. In order: a permit not in the
   * format of one is `permit_unknown`; one whose moment has come,
   * `permit_expired`, whether or not its row was deleted (and whether or not
   * this object gave it); one this object does not have, `permit_unknown`;
   * one of another card, `permit_card`; a face the card may not choose,
   * `face_unknown`. For either permit, a missing or excessive ordinal for a
   * limited face then gives `not_eligible`, before changing the choice.
   */
  async chooseFace(card: CardNamed | null, permit: string, face: string, availability: FaceAvailability): Promise<FaceChoice> {
    this.#checkTables();
    const sql = this.ctx.storage.sql;
    const key = this.#facePermitKey;
    let chooses: CardNamed;
    if (key !== null) {
      const signed = readSignedFacePermit(permit);
      if (signed === null) return { chosen: false, why: "permit_unknown" };
      // The last record of the card that has this `seq`, if a card's last record has it and gave a signed permit.
      const lastRecord = (): { scope_string: string; scoped_id: string; record_hash: string } | undefined =>
        sql.exec<{ scope_string: string; scoped_id: string; record_hash: string }>("SELECT scope_string, scoped_id, record_hash FROM permit_records WHERE seq = ?", signed.seq).toArray()[0];
      const record = lastRecord();
      if (record === undefined) return { chosen: false, why: "permit_unknown" };
      if (card !== null && (card.scopeString !== record.scope_string || card.scopedId !== record.scoped_id)) return { chosen: false, why: "permit_unknown" };
      const over = { log: this.settings.kind, scopeString: record.scope_string, scopedId: record.scoped_id, seq: signed.seq, recordHash: record.record_hash, issued: signed.issued, expires: signed.expires };
      if (!(await signedFacePermitVerifies(key, over, signed.mac))) return { chosen: false, why: "permit_unknown" };
      // From here on nothing waits: the card's last record read is the one the choice is written against.
      const nowMs = now().getTime();
      if (nowMs >= signed.expires * 1000) return { chosen: false, why: "permit_expired" };
      // The HMAC gave way: the card may have written a record meanwhile. The card's own row says the same, were the two ever to differ.
      const still = lastRecord();
      if (still === undefined || still.scope_string !== record.scope_string || still.scoped_id !== record.scoped_id || still.record_hash !== record.record_hash) return { chosen: false, why: "permit_unknown" };
      if (readCard(sql, this.settings.platforms, record.scope_string, record.scoped_id)?.lastSeq !== signed.seq) return { chosen: false, why: "permit_unknown" };
      chooses = { scopeString: record.scope_string, scopedId: record.scoped_id };
    } else {
      const expiresMs = facePermitExpiresMs(permit);
      if (expiresMs === null || card === null) return { chosen: false, why: "permit_unknown" };
      if (now().getTime() >= expiresMs) return { chosen: false, why: "permit_expired" };
      const sha256 = await facePermitSha256(permit);
      // From here on nothing waits: the row read is the one written against. Its `expires_ms` is the moment in the
      // permit, whose SHA-256 found it, so it is not looked at again.
      const row = sql.exec<{ scope_string: string; scoped_id: string }>("SELECT scope_string, scoped_id FROM face_permits WHERE permit_sha256 = ?", sha256).toArray()[0];
      if (row === undefined) return { chosen: false, why: "permit_unknown" };
      if (row.scope_string !== card.scopeString || row.scoped_id !== card.scopedId) return { chosen: false, why: "permit_card" };
      chooses = card;
    }
    if (availability === "none") return { chosen: false, why: "face_unknown" };
    if (availability.state === "kept") {
      const has = sql.exec<{ face: string }>("SELECT face FROM card_faces WHERE scope_string = ? AND scoped_id = ?", chooses.scopeString, chooses.scopedId).toArray()[0]?.face;
      if (has !== face) return { chosen: false, why: "face_unknown" };
    }
    if (availability.maxOrdinal !== undefined) {
      const ordinal = this.#viewsAtLastRecord ? findOrdinal(sql, chooses.scopeString, chooses.scopedId) : undefined;
      if (!eligibleForFace(availability.maxOrdinal, ordinal)) return { chosen: false, why: "not_eligible" };
    }
    this.#checkViews();
    sql.exec("INSERT OR REPLACE INTO card_faces (scope_string, scoped_id, face) VALUES (?, ?, ?)", chooses.scopeString, chooses.scopedId, face);
    return { chosen: true, page: this.#cardsOfShortId(shortId(chooses.scopedId)) };
  }

  /** The code of the face the card of this scoped ID, in the scope the pages show, chose; null for none (card-faces.ts). */
  pageFace(scopedId: string): string | null {
    this.#checkTables();
    const row = this.ctx.storage.sql.exec<{ face: string }>("SELECT face FROM card_faces WHERE scope_string = ? AND scoped_id = ?", scopeOf(this.settings.kind), scopedId).toArray()[0];
    return row?.face ?? null;
  }

  /**
   * How many cards are drawn by their own choice with each face now, by the
   * face's code, in the scope the pages show: the cards that chose it last
   * (`card_faces`) and give a place to an account on some platform now
   * (`view_slots`). A card that chose none is in no number, whatever the
   * default face is. A face no such card chose has no entry. The list of
   * faces orders "熱門" by it (api.ts, `getFaces`), and the admin says a
   * face's number before it is unlisted (admin/index.ts); no answer to
   * anyone else has the numbers. Every row of `card_faces` of the scope is read, each with the
   * card's rows of `view_slots`, found by the start of its primary key.
   *
   * While the views are behind the last record (rebuild.ts) there is no
   * telling which cards have an account, and the answer is null: the list
   * is still answered, in the order of faces with the same number.
   */
  faceUses(): Record<string, number> | null {
    this.#checkTables();
    if (!this.#viewsAtLastRecord) return null;
    const rows = this.ctx.storage.sql.exec<{ face: string; cards: number }>(
      `SELECT f.face AS face, COUNT(*) AS cards FROM card_faces f
        WHERE f.scope_string = ?
          AND EXISTS (SELECT 1 FROM view_slots s WHERE s.scope_string = f.scope_string AND s.scoped_id = f.scoped_id AND s.current IS NOT NULL)
        GROUP BY f.face`,
      scopeOf(this.settings.kind),
    );
    return Object.fromEntries(rows.toArray().map((r) => [r.face, r.cards]));
  }

  /** The public proof links and current Threads usernames for cards that chose this face. */
  proofsUsingFace(face: string): readonly (FaceProof & { scopedId: string })[] | null {
    this.#checkTables();
    if (!this.#viewsAtLastRecord) return null;
    return this.ctx.storage.sql.exec<FaceProof & { scopedId: string }>(
      `SELECT c.scoped_id AS scopedId, c.short_id AS shortId, s.current AS username FROM card_faces f
       JOIN view_cards c USING (scope_string, scoped_id)
       JOIN view_slots s USING (scope_string, scoped_id)
       WHERE f.scope_string = ? AND f.face = ? AND s.platform = ? AND s.current <> ''
       ORDER BY s.current, c.short_id`,
      scopeOf(this.settings.kind), face, PAGES_PLATFORM,
    ).toArray();
  }

  /** The state of one card and the number of records it was computed at. */
  cardState(scopeString: string, scopedId: string): CardStateAnswer {
    this.#checkTables();
    const { platforms } = this.settings;
    const stored = readCard(this.ctx.storage.sql, platforms, scopeString, scopedId);
    return { card: stored?.card ?? null, proofsOnLastDate: stored?.proofsOnLastDate ?? 0, count: this.#proofLogRow().count };
  }

  #latestCrlOrder(issuer: IssuerName): CrlOrder | undefined {
    return this.ctx.storage.kv.get<CrlOrder>(`crl-latest:${issuer}`);
  }

  /** A newer unbuilt CRL closes intake until this CRL or a newer one is indexed. */
  beginCrlTree(issuer: IssuerName, candidate: CrlOrder): void {
    this.#checkTables();
    const latest = this.#latestCrlOrder(issuer);
    if (latest && compareCrls(candidate, latest) <= 0) return;
    this.ctx.storage.sql.exec("INSERT OR IGNORE INTO crl_tree_pending (sha256, issuer, crl_number) VALUES (?, ?, ?)",
      candidate.sha256, issuer, candidate.crlNumber);
  }

  #crlSync = Promise.resolve();

  /** Read and apply notifications in order while other proof log operations continue. */
  syncCrlArchive(): Promise<void> {
    this.#checkTables();
    const sync = this.#crlSync.then(async () => {
      const index = await this.env.DATA.get(CRL_INDEX_KEY);
      const lines = index?.customMetadata?.tree === CRL_TREE_ID ? readIndex(await index.text()) : [];
      const indexed = new Set(lines.map((line) => line.sha256));
      const sql = this.ctx.storage.sql;
      this.ctx.storage.transactionSync(() => {
        const newest = newestOfEach((issuer) => {
          const candidates = newestCrlLines(lines, issuer);
          const first = candidates[0];
          const saved = this.#latestCrlOrder(issuer);
          const latest = first && (!saved || compareCrls(first, saved) >= 0) ? first : undefined;
          if (latest) this.ctx.storage.kv.put(`crl-latest:${issuer}`, { crlNumber: latest.crlNumber, sha256: latest.sha256 });
          const floor = latest ?? saved;
          for (const { sha256, crl_number } of sql.exec<{ sha256: string; crl_number: string }>(
            "SELECT sha256, crl_number FROM crl_tree_pending WHERE issuer = ?", issuer,
          ).toArray()) {
            if (indexed.has(sha256) || (floor && compareCrls({ sha256, crlNumber: crl_number }, floor) <= 0)) {
              sql.exec("DELETE FROM crl_tree_pending WHERE sha256 = ?", sha256);
            }
          }
          return latest ? candidates : [];
        });
        this.#writeNewestCrls(newest);
      });
    });
    this.#crlSync = sync.then(() => undefined, () => undefined);
    return sync;
  }

  /** Sets the fixture roots in the test and measurement builds. */
  setNewestCrls(newest: NewestCrls): void {
    this.#checkTables();
    this.ctx.storage.transactionSync(() => this.#writeNewestCrls(newest));
  }

  /** Updates the accepted CRLs and their arrival times in the current transaction. */
  #writeNewestCrls(newest: NewestCrls): void {
    const time = now().getTime();
    const sql = this.ctx.storage.sql;
    sql.exec("DELETE FROM newest_crls");
    for (const issuer of ISSUER_NAMES) {
      for (const [place, crl] of newest[issuer].entries()) {
        sql.exec("INSERT INTO newest_crls (issuer, place, root, crl_number, crl_date, sha256) VALUES (?, ?, ?, ?, ?, ?)",
          issuer, place, crl.root, crl.crlNumber, crl.crlDate, crl.sha256);
        // Told again, a CRL keeps its first time.
        sql.exec("INSERT OR IGNORE INTO crl_file_arrivals (issuer, sha256, first_ms) VALUES (?, ?, ?)", issuer, crl.sha256, time);
      }
    }
    sql.exec(
      `DELETE FROM crl_file_arrivals WHERE first_ms < ? AND NOT EXISTS
         (SELECT 1 FROM newest_crls n WHERE n.issuer = crl_file_arrivals.issuer AND n.sha256 = crl_file_arrivals.sha256)`,
      time - CRL_ARRIVAL_KEPT_MS,
    );
  }

  /** When a CRL among the newest was first told to the object. Every one has its row. */
  #firstTold(issuer: IssuerName, crl: KnownCrl): number {
    const row = this.ctx.storage.sql
      .exec<{ first_ms: number }>("SELECT first_ms FROM crl_file_arrivals WHERE issuer = ? AND sha256 = ?", issuer, crl.sha256)
      .toArray()[0];
    if (row === undefined) throw new Error("a CRL among the newest without the time it was first told");
    return row.first_ms;
  }

  /**
   * For each issuer key, its two newest usable CRLs as the mirror last told
   * them, the newest first: fewer than two, or none, if the archive has no
   * more. A record's `smt_root` is accepted only if it is the root of one
   * of them, and none is if the first one's date is too old
   * (spec/revocation-tree.md, "Who checks what").
   */
  newestCrls(): NewestCrls {
    this.#checkTables();
    return newestOfEach((issuer) =>
      this.ctx.storage.sql
        .exec<{ root: string; crl_number: string; crl_date: string; sha256: string }>("SELECT root, crl_number, crl_date, sha256 FROM newest_crls WHERE issuer = ? ORDER BY place", issuer)
        .toArray()
        .map((row) => ({ root: row.root, crlNumber: row.crl_number, crlDate: row.crl_date, sha256: row.sha256 })),
    );
  }

  /**
   * Deleting the challenges that have expired: due when the oldest one left
   * expires, and not at all when there is none. So the table holds the
   * challenges of the last 10 minutes and little more.
   */
  #expiredChallenges: TimedWork = {
    due: () => {
      const { oldest } = this.ctx.storage.sql.exec<{ oldest: number | null }>("SELECT MIN(issued_ms) AS oldest FROM challenges").one();
      return oldest === null ? null : oldest + CHALLENGE_LIFETIME_MS;
    },
    run: (time) => {
      this.ctx.storage.sql.exec("DELETE FROM challenges WHERE issued_ms <= ?", time - CHALLENGE_LIFETIME_MS);
    },
  };

  /**
   * Deleting the unsigned permits to choose a face that have expired: due when the
   * first one left expires, and not at all when there is none. So a permit
   * is kept no longer than it can be used, and a little more.
   */
  #expiredFacePermits: TimedWork = {
    due: () => this.ctx.storage.sql.exec<{ first: number | null }>("SELECT MIN(expires_ms) AS first FROM face_permits").one().first,
    run: (time) => {
      this.ctx.storage.sql.exec("DELETE FROM face_permits WHERE expires_ms <= ?", time);
    },
  };

  /**
   * The data bucket, for the files of the log directory. `protected` so
   * that the test build can make a write or a read of it go wrong, by
   * overriding this; nothing else does.
   */
  protected bucket(): FileBucket {
    return this.env.DATA;
  }

  /** How many log files a rollover may read to fix the redaction prefix (redaction-shards.ts). `protected` so that the test build can lower it; nothing else does. */
  protected shardReadsPerRollover(): number {
    return SHARD_READS_PER_ROLLOVER;
  }

  /** The bytes of the redaction history with the lines waiting for their records to be published: what `fitsHistoryBudget` counts against the limit. */
  redactionHistoryBytes(): number {
    const { bytes } = this.ctx.storage.sql.exec<{ bytes: number }>("SELECT COALESCE(SUM(length(line) + 1), 0) AS bytes FROM redaction_lines").one();
    return bytes + this.#deferredRedactionBytes();
  }

  /** The bytes of the lines waiting for their records to be published, with their LFs. */
  #deferredRedactionBytes(): number {
    return this.ctx.storage.sql.exec<{ bytes: number }>("SELECT COALESCE(SUM(length(line) + 1), 0) AS bytes FROM deferred_redactions").one().bytes;
  }

  missingRedactionRecords(): number[] {
    return this.ctx.storage.sql.exec<{ seq: number }>("SELECT seq FROM missing_redaction_records ORDER BY seq").toArray().map(row => row.seq);
  }

  /** Every accepted declaration by this card of this name, including refreshes after a withdrawal. */
  redactionPreview(target: RedactionTarget): { seq: number; kind: RedactionKind }[] {
    this.#checkTables();
    this.#checkViews();
    return this.ctx.storage.sql.exec<{ seq: number; kind: RedactionKind }>(
      "SELECT seq, kind FROM view_history WHERE scope_string = ? AND scoped_id = ? AND platform = ? AND after_username = ? ORDER BY seq",
      target.scopeString, target.scopedId, target.platform, target.username,
    ).toArray();
  }

  /** The confirmed records can still identify a retry after an alarm finished the rewrite. */
  withheldRecords(target: RedactionTarget): { seq: number; kind: RedactionKind }[] {
    return this.ctx.storage.sql.exec<{ seq: number; kind: RedactionKind }>(
      "SELECT seq, kind FROM withheld_accounts WHERE scope_string = ? AND scoped_id = ? AND platform = ? AND username = ? ORDER BY seq",
      target.scopeString, target.scopedId, target.platform, target.username,
    ).toArray();
  }

  // Daily publication, moving files and administrative rewrites share the same R2 keys.
  #fileWork = Promise.resolve();

  #withFileWork<T>(work: () => Promise<T>): Promise<T> {
    const result = this.#fileWork.then(work);
    this.#fileWork = result.then(() => undefined, () => undefined);
    return result;
  }

  /** Read only shards containing this card's records; verify moved shards against their saved digest. */
  async *#cardRecords(target: RedactionTarget) {
    const sql = this.ctx.storage.sql;
    const ids = sql.exec<{ seq: number }>(
      "SELECT DISTINCT seq FROM view_history WHERE scope_string = ? AND scoped_id = ? ORDER BY seq",
      target.scopeString, target.scopedId,
    ).toArray();
    let previousFile = -1;
    let lines: string[] = [];
    for (const { seq } of ids) {
      const before = Math.floor((seq - 1) / LINES_PER_FILE) * LINES_PER_FILE;
      if (before !== previousFile) {
        const full = sql.exec<{ file_sha256: string }>("SELECT file_sha256 FROM full_files WHERE records_before = ?", before).toArray()[0];
        lines = full ? await readFullFile(this.bucket(), before, full.file_sha256) : [];
        previousFile = before;
      }
      const line = lines[seq - before - 1] ?? sql.exec<{ line: string }>("SELECT line FROM records WHERE seq = ?", seq).one().line;
      const record = readRecordLine(this.settings.kind, line);
      if (!record || record.seq !== seq || record.scopeString !== target.scopeString || record.scopedId !== target.scopedId) throw new Error("unexpected card record");
      yield { record, line };
    }
  }

  async #restorationPlan(target: RedactionTarget, openings: Opening[], history: RedactionLog, versions: Map<number, number>) {
    const supplied = new Map(openings.map(o => [o.seq, o]));
    const seen = new Set<number>();
    for (const opening of openings) {
      if (seen.has(opening.seq) || !validSalt(opening.salt)) return { invalid: opening.seq };
      seen.add(opening.seq);
    }
    const sql = this.ctx.storage.sql;
    const { platforms, kind } = this.settings;
    const known = new Map(sql.exec<{ seq: number; username: string }>(
      "SELECT seq, username FROM withheld_accounts WHERE scope_string = ? AND scoped_id = ? AND platform = ?",
      target.scopeString, target.scopedId, target.platform,
    ).toArray().map(r => [r.seq, r.username]));
    const entries: PlannedAccount[] = [];
    const cardSeqs = new Set(sql.exec<{ seq: number }>(
      "SELECT seq FROM view_history WHERE scope_string = ? AND scoped_id = ? AND platform = ?", target.scopeString, target.scopedId, target.platform,
    ).toArray().map(row => row.seq));
    for (const seq of supplied.keys()) if (!cardSeqs.has(seq)) return { invalid: seq };
    let alreadyRestored = false;
    let current = newCard(platforms);
    let proposed = newCard(platforms);
    for await (const { record, line } of this.#cardRecords(target)) {
      const { seq, accounts } = record;
      const kinds = history.kinds(seq, accounts);
      const account = accounts.find(a => a.platform === target.platform);
      let changed = accounts;
      const opening = supplied.get(seq);
      if (opening && account && "username" in account && kinds.has(target.platform)
          && account.username === target.username && (opening.username ?? target.username) === account.username
          && opening.salt === account.salt) {
        if (opening.history + 1 !== versions.get(seq)) return { stale: true };
        alreadyRestored = true;
        supplied.delete(seq);
      }
      if (account && "commitment" in account) {
        if (!opening && (!known.has(seq) || known.get(seq) === target.username)) return { missing: seq };
        if (opening) {
          const username = opening.username ?? target.username;
          const edit = { action: "restore" as const, seq, salt: opening.salt, commitment: account.commitment };
          if (opening.history !== versions.get(seq)) return { stale: true };
          if (await accountCommitment({ platform: target.platform, username, salt: opening.salt }) !== account.commitment) return { invalid: seq };
          const restored = await rewriteAccount(kind, line, { ...target, username }, edit);
          if (username === target.username) {
            entries.push({ seq, kind: kinds.get(target.platform)!, commitment: account.commitment, salt: opening.salt });
            changed = readRecordLine(kind, restored)!.accounts;
          }
          supplied.delete(seq);
        }
      }
      const date = parseChallenge(record.challenge)!;
      // Verification, root, challenge and date are identical in both histories. Only the event rules can differ.
      const baseline = applyList(platforms, current, accounts, date, kinds);
      current = baseline.card;
      try {
        const after = applyList(platforms, proposed, changed, date, kinds);
        if (after.result.valid !== baseline.result.valid) return { conflict: seq };
        if (after.result.valid && baseline.result.valid) {
          const originalKinds = baseline.result.kinds;
          if (after.result.kinds.length !== originalKinds.length || after.result.kinds.some((k, i) => k.platform !== originalKinds[i]?.platform || k.kind !== originalKinds[i]?.kind)) return { conflict: seq };
        }
        proposed = after.card;
        if (platforms.some(p => proposed.slots.get(p.platform)?.switchCount !== current.slots.get(p.platform)?.switchCount)) return { conflict: seq };
      } catch (error) {
        if (error instanceof Error && error.message === "redactions") return { conflict: seq };
        throw error;
      }
    }
    if (supplied.size || (!entries.length && !alreadyRestored)) return { invalid: supplied.keys().next().value ?? openings[0]!.seq };
    return { entries };
  }

  async changeAccountRedaction(target: RedactionTarget, step: "preview" | "confirm" | "restore", confirmation: string | null, openings?: Opening[]): Promise<RedactionResult> {
    return this.#withFileWork(() => this.#changeAccountRedaction(target, step, confirmation, openings));
  }

  async #changeAccountRedaction(target: RedactionTarget, step: "preview" | "confirm" | "restore", confirmation: string | null, openings?: Opening[]): Promise<RedactionResult> {
    if (this.#rebuilding() || publishedStatesDate(this.ctx.storage.sql) !== null) return { waiting: true };
    const pendingPublication = this.#pendingPublication();
    let resumedSkipped: number;
    try {
      resumedSkipped = await this.#resumeRedaction();
      if (pendingPublication) await this.#publish();
    } catch (error) {
      if (!pendingPublication) throw error;
      logFailure("proof_log_not_published", error);
      return { publicationWaiting: true };
    }
    const action = step === "restore" ? "restore" : "redact";
    await this.viewsFilling;
    this.#checkViews();
    if (this.#paused || this.#rebuilding() || this.#replaced) throw new Error("proof log unavailable");
    const sql = this.ctx.storage.sql;
    const lastSeq = () => sql.exec<{ n: number | null }>("SELECT MAX(seq) AS n FROM view_history WHERE scope_string = ? AND scoped_id = ?", target.scopeString, target.scopedId).one().n;
    const until = lastSeq();
    const { history } = await bucketHistory(this.bucket());
    const digest = history.prefixHash(history.count);
    if (digest !== savedHistoryDigest(sql).digest) throw new Error("redaction history differs from the object");
    const versions = new Map<number, number>();
    const deferred = new Set<number>();
    const countLine = ({ seq, platform }: { seq: number; platform: string }) => {
      if (platform === target.platform) versions.set(seq, (versions.get(seq) ?? 0) + 1);
    };
    for (const line of history.accounts()) countLine(line);
    for (const row of sql.exec<{ seq: number; line: string }>("SELECT seq, line FROM deferred_redactions ORDER BY id")) {
      const line = JSON.parse(row.line);
      countLine(line);
      if (line.platform === target.platform) deferred.add(row.seq);
    }
    let entries: PlannedAccount[] = [];
    if (openings) {
      const plan = await this.#restorationPlan(target, openings, localHistory(sql), versions);
      if (!plan.entries) return plan;
      entries = plan.entries;
      if (!entries.length) {
        const rows = openings.filter(row => (row.username ?? target.username) === target.username);
        const pendingCount = rows.filter(row => deferred.has(row.seq)).length;
        return { published: rows.length - pendingCount, deferred: pendingCount, skipped: resumedSkipped };
      }
    } else {
      const visible = this.redactionPreview(target);
      const rows = visible.length ? visible : this.withheldRecords(target);
      if (!rows.length) return step === "preview" ? { rows: [] } : { stale: true };
      const version = rows.map(({ seq, kind }) => [seq, kind, (versions.get(seq) ?? 0) - (visible.length ? 0 : 1)]);
      const token = await sha256Hex(encoder.encode(JSON.stringify([target, version])));
      if (step === "preview" && !visible.length) return { withheld: rows.map(({ seq }) => ({ seq, history: versions.get(seq)! })) };
      if (step === "preview") {
        const pending = await this.#unpublished(visible.map(row => row.seq));
        return { rows: visible.map(row => ({ ...row, pending: pending.has(row.seq) })), confirmation: token };
      }
      if (confirmation !== token) return { stale: true };
      if (!visible.length) {
        const pendingCount = rows.filter(row => deferred.has(row.seq)).length;
        return { published: rows.length - pendingCount, deferred: pendingCount, skipped: resumedSkipped };
      }
      const kinds = new Map(rows.map(r => [r.seq, r.kind]));
      for await (const { record, line } of this.#cardRecords(target)) {
        const kind = kinds.get(record.seq);
        if (!kind) continue;
        const account = record.accounts.find(a => a.platform === target.platform)!;
        const commitment = await accountCommitment(account);
        await rewriteAccount(this.settings.kind, line, target, { seq: record.seq, commitment, action: "redact" });
        entries.push({ seq: record.seq, commitment, kind });
      }
    }
    const unpublished = await this.#unpublished(entries.map(entry => entry.seq));
    for (const entry of entries) if (unpublished.has(entry.seq)) entry.deferred = true;
    const job: RedactionJob = { id: crypto.randomUUID(), target, entries, action, date: formatDay(taiwanDay(now().getTime())), previousCount: history.count, previousDigest: digest };
    if (!fitsHistoryBudget(history.bytes, this.#deferredRedactionBytes(), job)) return { overBudget: true };
    // Checks the lines the job will write: `#finishRedaction` writes them.
    appendJob(history, job);
    if (until !== lastSeq() || savedHistoryDigest(sql).digest !== digest || this.#pendingRedaction() || this.#rebuilding()) return { stale: true };
    sql.exec("INSERT INTO redaction_job (id, job) VALUES (1, ?)", JSON.stringify(job));
    const skipped = await this.#resumeRedaction();
    const pendingCount = entries.filter(entry => entry.deferred).length;
    return { published: entries.length - pendingCount, deferred: pendingCount, skipped };
  }

  /**
   * The records of `seqs` that are not yet in the published proof log; in ascending order, each shard is read once. Moved full files are
   * already public. For a partially written shard use its actual length, including a PUT that succeeded before a
   * publication failed.
   */
  async #unpublished(seqs: readonly number[]): Promise<Set<number>> {
    const unpublished = new Set<number>();
    let beforeRead = -1;
    let publicThrough = 0;
    for (const seq of seqs) {
      const before = Math.floor((seq - 1) / LINES_PER_FILE) * LINES_PER_FILE;
      if (before !== beforeRead) {
        beforeRead = before;
        const full = this.ctx.storage.sql.exec("SELECT 1 FROM full_files WHERE records_before = ?", before).toArray().length;
        if (full) publicThrough = before + LINES_PER_FILE;
        else {
          const shard = await this.bucket().get(PROOF_LOG_DIRECTORY + proofLogFileName(before));
          publicThrough = before + (shard ? (await shard.text()).split("\n").length - 1 : 0);
        }
      }
      if (seq > publicThrough) unpublished.add(seq);
    }
    return unpublished;
  }

  #pendingRedaction(): RedactionJob | null {
    const row = this.ctx.storage.sql.exec<{ job: string }>("SELECT job FROM redaction_job WHERE id = 1").toArray()[0];
    return row ? JSON.parse(row.job) as RedactionJob : null;
  }

  async #resumeRedaction(): Promise<number> {
    const file = this.ctx.storage.sql.exec<{ start: number; last: number }>("SELECT start, last FROM deferred_file_work").toArray()[0];
    if (file) await this.#writeProofLogFile(file.start, file.last);
    const job = this.#pendingRedaction();
    return job ? this.#finishRedaction(job) : 0;
  }

  async #finishRedaction(job: RedactionJob): Promise<number> {
    const bucket = this.bucket();
    const sql = this.ctx.storage.sql;
    const { history, etag } = await bucketHistory(bucket, [job.previousCount]);
    const lines = publicLines(job);
    if (appendJob(history, job)) await this.#writeHistory(etag, lines, history);
    const byFile = new Map<number, PlannedAccount[]>();
    for (const entry of job.entries) {
      const before = Math.floor((entry.seq - 1) / LINES_PER_FILE) * LINES_PER_FILE;
      const entries = byFile.get(before) ?? [];
      entries.push(entry);
      byFile.set(before, entries);
    }
    for (const [before, entries] of byFile) {
      await this.#rewriteRedactedFile(before, job, entries);
    }
    const { target } = job;
    const args = [target.scopeString, target.scopedId, target.platform, target.username];
    this.ctx.storage.transactionSync(() => {
      for (const [i, line] of lines.entries()) sql.exec("INSERT OR REPLACE INTO redaction_lines VALUES (?, ?)", job.previousCount + i + 1, line);
      for (const entry of job.entries) {
        if (!entry.deferred) continue;
        sql.exec("INSERT OR IGNORE INTO deferred_redactions (job, seq, line) VALUES (?, ?, ?)", job.id!, entry.seq, auditLine(job, entry));
      }
      if (job.action === "redact") {
        for (const entry of job.entries) sql.exec("INSERT OR IGNORE INTO withheld_accounts VALUES (?, ?, ?, ?, ?, ?, ?)", ...args, entry.seq, entry.kind, entry.commitment);
      }
      this.#updateRedactionViews(job);
    });
    const skipped = await this.#rewriteRedactionSnapshots(job);
    await invalidateVisitorPages(visitorCache(), new URL("https://" + this.settings.siteHost), this.env.PROOF_LOG_OBJECT_NAME, this.settings.testProofLogClearedOn);
    this.ctx.storage.transactionSync(() => {
      if (job.action === "restore") sql.exec("DELETE FROM withheld_accounts WHERE scope_string = ? AND scoped_id = ? AND platform = ? AND username = ?", ...args);
      sql.exec("DELETE FROM redaction_file_digest");
      sql.exec("DELETE FROM redaction_job");
    });
    return skipped;
  }

  async #rewriteRedactedFile(before: number, job: RedactionJob, entries: PlannedAccount[]): Promise<void> {
    const sql = this.ctx.storage.sql;
    const bucket = this.bucket();
    const key = PROOF_LOG_DIRECTORY + proofLogFileName(before);
    const full = sql.exec<{ file_sha256: string }>("SELECT file_sha256 FROM full_files WHERE records_before = ?", before).toArray()[0];
    const object = await bucket.get(key);
    if (!object && full) throw new Error("missing full file");
    if (object) {
      const bytes = new Uint8Array(await object.arrayBuffer());
      const digest = await sha256Hex(bytes);
      const planned = sql.exec<{ sha: string }>("SELECT sha FROM redaction_file_digest WHERE records_before = ?", before).toArray()[0];
      if (full && digest !== full.file_sha256 && digest !== planned?.sha) throw new Error("full file digest changed");
      const lines = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes).split("\n");
      if (lines.pop() !== "" || (full && lines.length !== LINES_PER_FILE)) throw new Error("unexpected record file length");
      for (const entry of entries) {
        const i = entry.seq - before - 1;
        if (i >= lines.length) continue; // This record has not yet been published.
        lines[i] = (await rewriteAccount(this.settings.kind, lines[i]! + "\n", job.target, editOf(job, entry))).slice(0, -1);
      }
      const changed = encoder.encode(lines.join("\n") + "\n");
      const next = await sha256Hex(changed);
      if (digest !== next) {
        if (full) sql.exec("INSERT OR REPLACE INTO redaction_file_digest VALUES (?, ?)", before, next);
        await writeAndReadBack(bucket, key, changed, full ? { cacheControl: CACHE_FULL_FILE, contentType: TYPE_JSON_LINES } : DAILY_JSON_LINES, { etag: object.etag });
      }
      if (full) sql.exec("UPDATE full_files SET file_sha256 = ? WHERE records_before = ?", next, before);
    }
    if (!full) for (const entry of entries) {
      const { line } = sql.exec<{ line: string }>("SELECT line FROM records WHERE seq = ?", entry.seq).one();
      const changed = await rewriteAccount(this.settings.kind, line, job.target, editOf(job, entry));
      sql.exec("UPDATE records SET line = ? WHERE seq = ?", changed, entry.seq);
    }
  }

  #updateRedactionViews(job: RedactionJob): void {
    const sql = this.ctx.storage.sql;
    const { scopeString, scopedId, platform, username } = job.target;
    const card = readCard(sql, this.settings.platforms, scopeString, scopedId);
    if (!card) throw new Error("missing redaction target card");
    const changed = rewriteState(card.card, card.lastSeq, job);
    writeCard(sql, scopeString, scopedId, changed, card.proofsOnLastDate, card.lastSeq);
    if (this.#pendingPublication()) {
      const frozen = readCard(sql, this.settings.platforms, scopeString, scopedId, "cards_copy");
      if (frozen) writeCard(sql, scopeString, scopedId, rewriteState(frozen.card, frozen.lastSeq, job), frozen.proofsOnLastDate, frozen.lastSeq, "cards_copy");
    }
    const current = changed.slots.get(platform)?.current;
    sql.exec("UPDATE view_slots SET current = ? WHERE scope_string = ? AND scoped_id = ? AND platform = ?",
      typeof current === "string" ? current : current ? "" : null, scopeString, scopedId, platform);
    const edits = new Set(job.entries.map(e => e.seq));
    const rows = sql.exec<{ seq: number; kind: Kind; after_username: string | null }>(
      "SELECT seq, kind, after_username FROM view_history WHERE scope_string = ? AND scoped_id = ? AND platform = ? ORDER BY seq", scopeString, scopedId, platform,
    ).toArray();
    let last: string | null = null;
    for (const row of rows) {
      const after = edits.has(row.seq) ? (job.action === "redact" ? null : username) : row.after_username;
      sql.exec("UPDATE view_history SET before_username = ?, after_username = ? WHERE seq = ? AND platform = ?", last, after, row.seq, platform);
      if (row.kind !== "withdraw") last = after;
    }
  }

  async #rewriteRedactionSnapshots(job: RedactionJob): Promise<number> {
    const bucket = this.bucket();
    const sql = this.ctx.storage.sql;
    const first = sql.exec<{ first: string | null }>("SELECT MIN(date) AS first FROM (SELECT date FROM publication_intents UNION ALL SELECT date FROM published)").one().first;
    let skipped = 0;
    const publishedCount = (date: string) => {
      if (first === null || date < first) {
        skipped++;
        return null;
      }
      return sql.exec<{ count: number }>("SELECT count FROM publication_intents WHERE date = ? UNION SELECT count FROM published WHERE date = ?", date, date).one().count;
    };
    const rewriteIfChanged = async (key: string, chunks: () => AsyncGenerator<Uint8Array>) => {
      const old = await bucket.get(key);
      if (!old) return;
      const original = await lengthAndSha256(old.body);
      const next = await lengthAndSha256(chunks());
      if (next.sha256 !== original.sha256) {
        await writeStreamAndReadBack(bucket, key, { ...next, stream: streamOf(chunks()) }, DAILY_JSON_LINES, { etag: old.etag });
      }
    };
    const rewriteSummary = async (key: string, count: number) => {
      if (job.entries[0]!.seq > count) return;
      const { scopeString, scopedId } = job.target;
      const ordinal = ordinalOf(sql, scopeString, scopedId);
      const batch = summaryRecords(sql, scopeString, ordinal - 1, 1, count);
      if (!batch || batch.last !== ordinal) throw new Error("missing summary records for redaction target");
      const { platform, username } = job.target;
      const spans = summaryCards(batch.records)[0]!.accounts.get(platform) ?? [];
      const fromName = job.action === "redact" ? username : null;
      const toName = job.action === "redact" ? null : username;
      await rewriteIfChanged(key, () => this.#rewriteSnapshotRows(key, job, line => {
        // A failed daily PUT can leave latest at an older prefix. Each stored
        // span has the same position and start, but may still be open there.
        // Only rewrite names. Missing or malformed counts must not block
        // redaction or be silently replaced with zero.
        const row = JSON.parse(line);
        const stored: { from: string; username: string | null }[] = row.accounts[platform] ?? [];
        let changed = false;
        for (const [i, span] of stored.entries()) {
          const expected = spans[i];
          if (!expected || formatDay(expected.from) !== span.from) throw new Error("summary span differs from the record history");
          if (span.username === fromName && expected.username === toName) {
            span.username = toName;
            changed = true;
          }
        }
        return changed ? JSON.stringify(row) : line;
      }));
    };
    // Retention is by file: a failed daily job can leave gaps, or an older latest summary.
    let cursor: string | undefined;

    do {
      const files = await bucket.list({ prefix: SUMMARY_DIRECTORY, cursor });
      for (const { key } of files.objects) {
        if (!key.endsWith(".jsonl")) continue;
        const date = key.slice(SUMMARY_DIRECTORY.length, -".jsonl".length);
        const day = parseDay(date);
        if (day === null || key !== summaryKey(day)) continue;
        const count = publishedCount(date);
        if (count === null) continue;
        await rewriteSummary(key, count);
      }
      cursor = files.truncated ? files.cursor : undefined;
    } while (cursor);
    const latestCount = await this.#latestSummaryCount();
    if (latestCount !== undefined) {
      await rewriteSummary(SUMMARY_LATEST, latestCount);
    } else if (first !== null) {
      // After bucket-only recovery, latest can outlive every local receipt of its write.
      const latest = await bucket.get(SUMMARY_LATEST);
      if (latest) {
        await latest.body.cancel();
        const newest = sql.exec<{ date: string; count: number }>("SELECT date, count FROM published WHERE in_bucket = 1 ORDER BY date DESC LIMIT 1").one();
        await this.#writeSummary(parseDay(newest.date)!, newest.count);
      }
    }
    do {
      const files = await bucket.list({ prefix: PROOF_LOG_DIRECTORY + "card-state/", cursor });
      for (const { key } of files.objects) {
        const date = key.slice((PROOF_LOG_DIRECTORY + "card-state/").length, -".jsonl".length);
        const day = parseDay(date);
        if (day === null || key !== cardStateFileKey(day)) continue;
        const count = publishedCount(date);
        if (count !== null && job.entries[0]!.seq <= count) await rewriteIfChanged(key, () => this.#rewriteSnapshotRows(key, job, line => {
          const read = readCardStateFile(this.settings.kind, encoder.encode(line + "\n"));
          if (!read.valid || read.rows.length !== 1) throw new Error("invalid card state row");
          const row = read.rows[0]!;
          return cardStateFileWriter(this.settings.kind)({ ...row, card: rewriteState(row.card, row.lastSeq, job) }).trimEnd();
        }));
      }
      cursor = files.truncated ? files.cursor : undefined;
    } while (cursor);
    return skipped;
  }

  async *#rewriteSnapshotRows(key: string, job: RedactionJob, replace: (line: string) => string): AsyncGenerator<Uint8Array> {
    const file = await this.bucket().get(key);
    if (!file) throw new Error("missing dated snapshot");
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    let tail = "";
    for await (const chunk of file.body) {
      const lines = (tail + decoder.decode(chunk, { stream: true })).split("\n");
      tail = lines.pop()!;
      for (const [i, line] of lines.entries()) {
        const value = JSON.parse(line);
        if (value.scoped_id === job.target.scopedId && (value.scope_string === undefined || value.scope_string === job.target.scopeString)) lines[i] = replace(line);
      }
      if (lines.length) yield encoder.encode(lines.join("\n") + "\n");
    }
    if (tail + decoder.decode() !== "") throw new Error("incomplete card state file");
  }

  /** The hourly migration visits at most eight full files, resuming at the last checked file. */
  async maintainFileCache(): Promise<void> {
    await this.#withFileWork(() => this.#maintainFileCache());
  }

  async #maintainFileCache(): Promise<void> {
    await this.#resumeRedaction();
    const cursorKey = "full-file-hour-cache";
    const after = await this.ctx.storage.get<number>(cursorKey) ?? -1;
    const files = this.ctx.storage.sql.exec<{ records_before: number; file_sha256: string }>(
      "SELECT records_before, file_sha256 FROM full_files WHERE records_before > ? ORDER BY records_before LIMIT 8", after,
    ).toArray();
    const bucket = this.bucket();
    for (const file of files) {
      const key = PROOF_LOG_DIRECTORY + proofLogFileName(file.records_before);
      const object = await bucket.get(key);
      if (!object) throw new Error("a full log file is missing");
      if (object.httpMetadata?.cacheControl !== CACHE_FULL_FILE) {
        const bytes = new Uint8Array(await object.arrayBuffer());
        if (await sha256Hex(bytes) !== file.file_sha256) throw new Error("a full log file differs from its stored digest");
        await writeAndReadBack(bucket, key, bytes, { cacheControl: CACHE_FULL_FILE, contentType: TYPE_JSON_LINES }, { etag: object.etag });
      } else {
        await object.body.cancel();
      }
      await this.ctx.storage.put(cursorKey, file.records_before);
    }
  }

  /**
   * The number of records before the first log file that is full and
   * still in this object, or null if the object keeps no full file: its
   * rows of `records` begin at that file, and the proof log has all the
   * records of it.
   */
  #firstFullFile(): number | null {
    const { first } = this.ctx.storage.sql.exec<{ first: number | null }>("SELECT MIN(seq) AS first FROM records").one();
    return first !== null && this.#proofLogRow().count >= first - 1 + LINES_PER_FILE ? first - 1 : null;
  }

  /** The failures in a row of moving the full files, and when they are tried again. */
  readonly #moveRetries = new Retries(this.ctx.storage.sql, "full_files", LONGEST_RETRY_MS);
  /** The move of the full files that is going on, if one is. */
  #moving: Promise<void> | null = null;

  /**
   * Moving the log files that are full to the data bucket: due as soon
   * as the object keeps a full file, and after a failure when the wait of
   * the failures in a row so far is over (`Retries`): a minute after the
   * first.
   * A failure is this piece's own: one line says so, and the alarm goes on
   * to the other pieces.
   */
  #fullFiles: TimedWork = {
    due: () => (this.#rebuilding() || this.#pendingPublication() || this.#firstFullFile() === null ? null : (this.#moveRetries.againAt() ?? 0)),
    run: async (time) => {
      try {
        await this.#moveFullFiles();
      } catch (e) {
        this.#moveRetries.failedAt(time);
        logFailure("full_file_not_moved", e);
      }
    },
  };

  /**
   * Moves every full log file this object still keeps to the data
   * bucket, the earliest first. One move at a time: whoever asks while one
   * is going on waits for that one.
   */
  #moveFullFiles(through = Infinity): Promise<void> {
    this.#moving ??= (async () => {
      // Not while the views are being filled from the files and the records as they are now.
      await this.viewsFilling;
      for (let before = this.#firstFullFile(); before !== null && before + LINES_PER_FILE <= through; before = this.#firstFullFile()) {
        await this.#moveFile(before);
      }
      // Whichever piece of timed work moved them (this one, or the daily publication first of all): the next failure is
      // a first one, and the next file that fills is moved at once.
      this.#moveRetries.succeeded();
    })().finally(() => {
      this.#moving = null;
    });
    return this.#moving;
  }

  /**
   * Moves one full log file, the one that follows the first `before`
   * records: writes the file and its record hash list to the data bucket,
   * each read back and compared byte for byte, and only then deletes the
   * file's records here (spec/record.md, "The published proof log").
   *
   * - The log file is written before its list: at no moment does the
   *   bucket hold a list without a log file (spec/record.md, "Record
   *   hash lists").
   * - Both are computed from the stored records alone, so a move that
   *   broke off anywhere is simply made again, and writes the same bytes.
   * - The records are deleted in the transaction that notes the file in
   *   `full_files`: the object keeps a record or knows its file, never
   *   neither.
   *
   * A record can be written while this waits for the bucket; it belongs to
   * a later file, and nothing here reads it.
   */
  async #moveFile(before: number): Promise<void> {
    const sql = this.ctx.storage.sql;
    const last = before + LINES_PER_FILE;
    if (before % LINES_PER_FILE !== 0) throw new Error("the stored records do not begin at a log file");
    const { sha256, fingerprintAfter } = await this.#writeProofLogFile(before, last);
    this.ctx.storage.transactionSync(() => {
      sql.exec("INSERT INTO full_files (records_before, fingerprint_after, file_sha256) VALUES (?, ?, ?)", before, fingerprintAfter, sha256);
      sql.exec("DELETE FROM records WHERE seq > ? AND seq <= ?", before, last);
    });
  }

  /**
   * Writes `lines` after the redaction history the bucket holds as the object of `etag` (with null, holds none),
   * streamed from the bucket and not held; `history` is that history with `lines` added (`RedactionLog.add`), which
   * gives the length and the SHA-256 of what is written. Throws if the object is no longer that one.
   */
  async #writeHistory(etag: string | null, lines: readonly string[], history: RedactionLog): Promise<void> {
    const bucket = this.bucket();
    async function* chunks(): AsyncGenerator<Uint8Array> {
      if (etag !== null) {
        const old = await bucket.get(REDACTIONS_FILE);
        if (old?.etag !== etag) {
          await old?.body.cancel();
          throw new Error("redaction history changed while it was being written");
        }
        for await (const chunk of old.body) yield chunk;
      }
      yield encoder.encode(lines.map(line => line + "\n").join(""));
    }
    await writeStreamAndReadBack(bucket, REDACTIONS_FILE, { stream: streamOf(chunks()), length: history.bytes, sha256: history.prefixHash(history.count) }, DAILY_JSON_LINES, { etag });
  }

  async #publishDeferred(before: number, last: number): Promise<void> {
    const sql = this.ctx.storage.sql;
    if (!sql.exec("SELECT 1 FROM deferred_redactions WHERE seq > ? AND seq <= ? LIMIT 1", before, last).toArray().length) return;
    if (this.#pendingRedaction()) throw new Error("deferred publication waits for the redaction job");
    sql.exec("INSERT OR IGNORE INTO deferred_file_work VALUES (1, ?, ?)", before, last);
    const saved = savedHistoryDigest(sql);
    const { history, etag } = await bucketHistory(this.bucket(), [saved.count]);
    if (history.count < saved.count || history.prefixHash(saved.count) !== saved.digest) throw new Error("redaction history differs from the object");
    // An earlier try may have written the lines already, dated as they were then.
    const written = history.count > saved.count;
    const date = written ? history.lastDate : formatDay(taiwanDay(now().getTime()));
    const lines = deferredLines(sql, saved.lastDate, before, last, date);
    if (appendOnce(history, saved.count, lines)) await this.#writeHistory(etag, lines, history);
    this.ctx.storage.transactionSync(() => {
      for (const line of lines) sql.exec("INSERT INTO redaction_lines (line) VALUES (?)", line);
      sql.exec("DELETE FROM deferred_redactions WHERE seq > ? AND seq <= ?", before, last);
    });
  }

  /**
   * Writes the log file of the stored records after the first `before`
   * up to `last`, both counts of records, and then its record hash list,
   * each read back and compared byte for byte.
   * Returns the SHA-256 of the file and the proof log fingerprint at its end.
   * Throws unless the object keeps every one of those records and knows
   * the fingerprint at the end of the file before. The file is up to some
   * 20 MB: its lines are written into one buffer, without a second copy as
   * text, which is let go when this returns.
   */
  async #writeProofLogFile(before: number, last: number): Promise<{ sha256: string; fingerprintAfter: string }> {
    const sql = this.ctx.storage.sql;
    // The first line of the list: the proof log fingerprint at the end of the file before, which is no longer in `records`.
    const interrupted = sql.exec<{ start: number; last: number }>("SELECT start, last FROM deferred_file_work").toArray()[0];
    if (interrupted && (interrupted.start !== before || interrupted.last !== last)) throw new Error("another shard publication is incomplete");
    const fingerprintBefore = before === 0 ? EMPTY_FINGERPRINT : sql.exec<{ fingerprint_after: string }>("SELECT fingerprint_after FROM full_files WHERE records_before = ?", before - LINES_PER_FILE).toArray()[0]?.fingerprint_after;
    if (fingerprintBefore === undefined) throw new Error("the file before the log file is not among the full files");
    const { lines, length } = sql.exec<{ lines: number; length: number | null }>("SELECT COUNT(*) AS lines, SUM(LENGTH(CAST(line AS BLOB))) AS length FROM records WHERE seq > ? AND seq <= ?", before, last).one();
    if (lines !== last - before) throw new Error("the stored records are not the records of the log file");
    const file = new Uint8Array(length ?? 0);
    const encoder = new TextEncoder();
    const hashes: string[] = [];
    let at = 0;
    let fingerprintAfter = "";
    for (const row of sql.exec<{ line: string; record_hash: string; fingerprint: string }>("SELECT line, record_hash, fingerprint FROM records WHERE seq > ? AND seq <= ? ORDER BY seq", before, last)) {
      const { read, written } = encoder.encodeInto(row.line, file.subarray(at));
      if (read !== row.line.length) throw new Error("the stored lines are longer than they were counted");
      at += written;
      hashes.push(row.record_hash);
      fingerprintAfter = row.fingerprint;
    }
    if (at !== file.length) throw new Error("the stored lines are shorter than they were counted");
    const bucket = this.bucket();
    const full = last - before === LINES_PER_FILE;
    const key = PROOF_LOG_DIRECTORY + proofLogFileName(before);
    const pending = this.#pendingRedaction();
    if (pending?.entries.some(e => e.deferred && e.seq > before && e.seq <= last)) throw new Error("publication waits for the deferred redaction");
    if (pending && pending.entries.some(e => e.seq > before && e.seq <= last)) {
      const old = await bucket.get(key);
      if (old) {
        const saved = new Uint8Array(await old.arrayBuffer());
        if (saved.every((b, i) => b === file[i]) && saved.length === file.length) {
          const listKey = PROOF_LOG_DIRECTORY + hashListName(before);
          const list = await bucket.get(listKey);
          if (list && await list.text() === hashList(fingerprintBefore, hashes)) return { sha256: await sha256Hex(saved), fingerprintAfter };
        }
        if (saved.length > file.length || !saved.every((b, i) => b === file[i])) throw new Error("publication waits for interrupted record rewrite");
      }
    }
    await this.#publishDeferred(before, last);
    const sha256 = await writeAndReadBack(bucket, PROOF_LOG_DIRECTORY + proofLogFileName(before), file, { cacheControl: full ? CACHE_FULL_FILE : CACHE_DAILY, contentType: TYPE_JSON_LINES });
    await writeAndReadBack(bucket, PROOF_LOG_DIRECTORY + hashListName(before), encoder.encode(hashList(fingerprintBefore, hashes)), { cacheControl: full ? CACHE_FULL_HASH_LIST : CACHE_DAILY, contentType: TYPE_TEXT });
    sql.exec("DELETE FROM deferred_file_work WHERE start = ? AND last = ?", before, last);
    return { sha256, fingerprintAfter };
  }

  /**
   * The last line this object wrote to the data bucket's fingerprint file
   * and read back, or null if it never published the proof log: what
   * `GET /api/v1/fingerprint` answers from. It is what the object keeps of
   * its own writing; the bucket is not asked.
   */
  lastPublished(): FingerprintLine | null {
    this.#checkTables();
    const row = this.ctx.storage.sql.exec<{ date: string; count: number; fingerprint: string }>("SELECT date, count, fingerprint FROM published WHERE in_bucket = 1 ORDER BY date DESC LIMIT 1").toArray()[0];
    return row === undefined ? null : this.#lineOf(row);
  }

  /** A row of `published` as a line of the fingerprint file. */
  #lineOf(row: { date: string; count: number; fingerprint: string }): FingerprintLine {
    const date = parseDay(row.date);
    if (date === null) throw new Error("published: a date is not a date");
    const history = this.ctx.storage.sql.exec<{ redactions: number; redactions_hash: string }>(
      "SELECT redactions, redactions_hash FROM published_redactions WHERE date = ?", row.date).toArray()[0];
    return { date, count: row.count, fingerprint: row.fingerprint, ...history };
  }

  /** The publication that is going on, if one is: a rebuild from the proof log does not begin inside it. */
  #publishing: Promise<void> | null = null;

  /** The failures in a row of publishing the proof log, and when it is tried again. */
  readonly #publishRetries = new Retries(this.ctx.storage.sql, "publication", LONGEST_RETRY_MS);

  /** When the date after `last` begins in Taiwan; for null, nothing published yet, the date after the one the object first ran on (`first_day`). */
  #dateAfter(last: string | null): number {
    const date = parseDay(last ?? this.ctx.storage.sql.exec<{ date: string }>("SELECT date FROM first_day WHERE id = 1").one().date);
    if (date === null) throw new Error("the date of a publication is not a date");
    return startOfTaiwanDay(date + 1);
  }

  /**
   * Publishing the proof log, once for each date in Taiwan (ADR-0027): due
   * when the date after the last published one begins (after the date the
   * object first ran, for a proof log never published), and at once while a
   * line it wrote is not in the bucket's fingerprint file yet; after a
   * failure, not before the wait of the failures in a row so far is over
   * (`Retries`): a minute after the first. A date on which the alarm never
   * rang gets no line afterwards: a line is dated the day it is written
   * (spec/record.md).
   *
   * Not while the proof log is paused: the states of the cards were then
   * computed by other rules than this build's, and the card state file
   * would be published as this build's. Full files are moved all the same
   * (`#fullFiles`).
   *
   * A failure is this piece's own: one line says so, and the alarm goes on
   * to the other pieces.
   *
   * Nothing here keeps two publications, or a publication and a move of a
   * full file, from running at once: an object has one alarm, whose
   * handler does not run twice at once (README.md, "每天換日公布證明紀錄",
   * has the sentence of Cloudflare's documentation), and the handler runs
   * the pieces of `timedWork()` one after the other. Both write the log file of the
   * same name at different times, so this is what the order of their
   * writes rests on.
   */
  #dailyPublication: TimedWork = {
    due: () => {
      // Nor while a rebuild from the proof log runs: the line and the card state file would be of the states it is about to replace.
      const sql = this.ctx.storage.sql;
      if (this.#paused || this.#rebuilding() || publishedStatesDate(sql) !== null) return null;
      const { last, behind } = sql.exec<{ last: string | null; behind: number }>("SELECT MAX(date) AS last, COALESCE(SUM(in_bucket = 0), 0) AS behind FROM published").one();
      const again = this.#publishRetries.againAt() ?? 0;
      if (behind > 0 || this.#pendingPublication()) return again;
      return Math.max(this.#dateAfter(last), again);
    },
    run: async (time) => {
      try {
        this.#publishing = this.#publish();
        await this.#publishing;
        this.#publishRetries.succeeded();
        // The newest line is in the bucket now: its declaration summary has not failed yet (`#dailySummary`).
        this.#summaryRetries.succeeded();
        this.#faceMapRetries.succeeded();
      } catch (e) {
        this.#publishRetries.failedAt(time);
        logFailure(e instanceof FingerprintFileDiffers ? "fingerprint_file_differs" : "proof_log_not_published", e);
      } finally {
        this.#publishing = null;
      }
    },
  };

  /**
   * Publishes the proof log as it is at one moment of today's date in Taiwan
   * (ADR-0027; spec/record.md, "What is published when"), in this order:
   *
   *   0. every full log file is moved to the bucket (`#moveFullFiles`);
   *   1. the last log file, which is not full, and its record hash
   *      list, over those of the day before;
   *   2. the card state file of the date;
   *   3. the line of the date: the row of `published`, then the
   *      fingerprint file with it.
   *
   * The declaration summary of the date is not part of it: it is written
   * afterwards from the line, and failing does not hold the line up
   * (`#dailySummary`).
   *
   * - **One moment.** The count and the proof log fingerprint are read, and
   *   the card state table copied, without waiting for anything in
   *   between (`#publicationMoment`). Everything is written from that
   *   moment: the last file from the records up to the count, which never
   *   change, the card state file from the copy, so that it is the
   *   states after exactly the line's `count` records (spec/record-rules.md,
   *   "The card state file"). Records written while the bucket is
   *   written wait for the next date. The copy is dropped when the publication
   *   completes, or an unfinished publication is retired after the date changes.
   * - **The line comes last**, and not at all if anything before it
   *   failed: every record a line covers can be downloaded when the line
   *   is there. A publication that broke off before the row was written is
   *   resumed at its saved count. A date that ended without a public line keeps its intent only.
   * - **The row decides.** Once the row of a date is written, nothing of
   *   that date is published again, and its line never changes
   *   (spec/record.md: "publishing again on the same date … with more
   *   records it is refused"). If the fingerprint file could not be
   *   written after it, same-day retries write the file again from the table.
   * - **The fingerprint file is written from the table**, whole, and only
   *   over a file that is the beginning of it (`#fingerprintFileToWrite`): no line
   *   that is in the bucket's file is ever taken out of it or changed. A
   *   file that has anything else stops the publication before it writes
   *   anything, of this date and of every later one, until somebody has
   *   looked: the bucket may hold the log directory of another object.
   * - The last log file has the name a full one gets once it is full,
   *   so it is written here only, in the alarm's work, where no move of a
   *   full file runs meanwhile (`#moveFile`).
   */
  async #publish(): Promise<void> {
    const sql = this.ctx.storage.sql;
    const compared = await this.#fingerprintFileToWrite();
    const today = formatDay(taiwanDay(now().getTime()));
    if (compared.behind) {
      // Only complete lines in the bucket can confirm an earlier publication.
      // This also settles unconfirmed rows from before publication intents existed.
      const expired = sql.exec<{ date: string }>(
        "SELECT date FROM published WHERE in_bucket = 0 AND date < ? ORDER BY date", today,
      ).toArray();
      if (expired.some(row => row.date === compared.partialDate)) {
        // Drop only the unfinished line, conditional on the bytes we compared.
        const prefix = compared.file.subarray(0, compared.completeBytes);
        await writeAndReadBack(this.bucket(), FINGERPRINT_FILE, prefix, DAILY_JSON_LINES, { etag: compared.etag });
      }
      this.ctx.storage.transactionSync(() => {
        for (const { date } of expired) {
          if (compared.lastCompleteDate !== null && date <= compared.lastCompleteDate) {
            sql.exec("UPDATE published SET in_bucket = 1 WHERE date = ?", date);
          } else {
            sql.exec("INSERT OR IGNORE INTO publication_intents SELECT date, count, fingerprint, 0, 'verified' FROM published WHERE date = ?", date);
            sql.exec("DELETE FROM published_redactions WHERE date = ?", date);
            sql.exec("DELETE FROM published WHERE date = ?", date);
          }
        }
      });
    }
    let pending = this.#pendingPublication();
    if (pending && pending.date !== today) {
      // An unfinished snapshot can already be public, even if its PUT lost the
      // reply. Repair that snapshot before releasing the frozen card states.
      const oldDay = parseDay(pending.date)!;
      if (pending.state_file === "writing") {
        const stored = await this.bucket().get(cardStateFileKey(oldDay));
        if (stored) {
          await stored.body.cancel();
          await this.#writeCardStateFile(oldDay);
        }
      }
      this.#finishPublication(pending.date);
      pending = undefined;
    }
    const moment = pending ? { ...pending, date: parseDay(pending.date)! } : this.#publicationMoment();
    if (moment) {
      const date = formatDay(moment.date);
      if (!sql.exec("SELECT 1 FROM published WHERE date = ?", date).toArray().length) {
        await this.#moveFullFiles(moment.count);
        await this.#writeLastFile(moment.count);
        if (pending && pending.count === this.#proofLogRow().count) {
          // A maintainer may have repaired an unreadable card at the same log position.
          this.ctx.storage.transactionSync(() => copyCards(sql));
        }
        sql.exec("UPDATE publication_intents SET state_file = 'writing' WHERE date = ?", date);
        await this.#writeCardStateFile(moment.date);
        sql.exec("UPDATE publication_intents SET state_file = 'verified' WHERE date = ?", date);
        // A line is dated the day it is written: not this one, if the date changed while the bucket was written.
        if (taiwanDay(now().getTime()) !== moment.date) throw new Error("the date changed while the proof log was being published");
        const previous = sql.exec<{ redactions: number; redactions_hash: string }>("SELECT redactions, redactions_hash FROM published_redactions ORDER BY date DESC LIMIT 1").toArray()[0];
        const { history, etag } = await bucketHistory(this.bucket(), [previous?.redactions ?? 0]);
        if (previous) history.checkPublication(moment.count, previous.redactions, previous.redactions_hash);
        // With more log files to read than one rollover may, the prefix stays where it was (#1296).
        const accounts = (previous?.redactions ?? 0) === history.count ? null
          : await prefixAccounts(this.bucket(), PROOF_LOG_DIRECTORY, this.#shardSummaries(), this.settings.kind, moment.count, history, this.shardReadsPerRollover());
        const fixed = !accounts ? previous?.redactions ?? 0 : await history.publicationPrefix(accounts, previous?.redactions ?? 0,
          (seq, platform, kind) => sql.exec<{ kind: string }>(
            "SELECT kind FROM view_history WHERE seq = ? AND platform = ?", seq, platform,
          ).toArray()[0]?.kind === kind,
        );
        // A count found only once the history was read: its hash is read again, from the same object.
        const digest = fixed === (previous?.redactions ?? 0) || fixed === history.count ? history.prefixHash(fixed) : await this.#bucketPrefixHash(fixed, etag);
        if (taiwanDay(now().getTime()) !== moment.date) throw new Error("the publication date changed");
        this.ctx.storage.transactionSync(() => {
          if (fixed) sql.exec("INSERT INTO published_redactions VALUES (?, ?, ?)", formatDay(moment.date), fixed, digest);
          sql.exec("INSERT INTO published (date, count, fingerprint, in_bucket) VALUES (?, ?, ?, 0)", formatDay(moment.date), moment.count, moment.fingerprint);
        });
      }
    }
    await this.#writeFingerprintFile();
    if (moment) this.#finishPublication(formatDay(moment.date));
  }

  /** The SHA-256 of the first `count` lines of the redaction history in the bucket, which must still be the object of `etag`. */
  async #bucketPrefixHash(count: number, etag: string | null): Promise<string> {
    const again = await bucketHistory(this.bucket(), [count]);
    if (again.etag !== etag) throw new Error("redaction history changed while it was being read");
    return again.history.prefixHash(count);
  }

  /** The summaries of the published log files in `redaction_shards`. */
  #shardSummaries(): ShardSummaries {
    const sql = this.ctx.storage.sql;
    return {
      all: () => new Map(sql.exec<{ records_before: number; etag: string; records: number; history_lines: number; accounts: string }>(
        "SELECT records_before, etag, records, history_lines, accounts FROM redaction_shards",
      ).toArray().map(row => [row.records_before, { etag: row.etag, records: row.records, historyLines: row.history_lines, accounts: JSON.parse(row.accounts) }])),
      put: (before, summary) => void sql.exec("INSERT OR REPLACE INTO redaction_shards VALUES (?, ?, ?, ?, ?)",
        before, summary.etag, summary.records, summary.historyLines, JSON.stringify(summary.accounts)),
    };
  }

  #pendingPublication() {
    return this.ctx.storage.sql.exec<{ date: string; count: number; fingerprint: string; state_file: string }>(
      "SELECT date, count, fingerprint, state_file FROM publication_intents WHERE pending = 1 LIMIT 1",
    ).toArray()[0];
  }

  #finishPublication(date: string): void {
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec("UPDATE publication_intents SET pending = 0 WHERE date = ?", date);
      dropCardsCopy(this.ctx.storage.sql);
    });
  }

  /**
   * The moment the proof log is published as, for today's date in Taiwan, or
   * null if today's line is written already: the count and the proof log
   * fingerprint, and a copy of the card state table (`copyCards`),
   * all without waiting for anything in between. What the publication
   * writes afterwards is read from these alone: the records up to the
   * count, which never change, and the copy.
   */
  #publicationMoment(): { date: Day; count: number; fingerprint: string } | null {
    const sql = this.ctx.storage.sql;
    const date = taiwanDay(now().getTime());
    const { last } = sql.exec<{ last: string | null }>("SELECT MAX(date) AS last FROM published").one();
    if (last !== null && last >= formatDay(date)) {
      if (last === formatDay(date)) return null;
      throw new Error("the proof log is already published for a later date than today");
    }
    const { count, fingerprint } = this.#proofLogRow();
    if (this.#pendingRedaction()?.entries.some(entry => entry.deferred && entry.seq <= count)) {
      throw new Error("publication waits for the deferred redaction");
    }
    this.ctx.storage.transactionSync(() => {
      copyCards(sql);
      sql.exec("INSERT OR REPLACE INTO publication_intents VALUES (?, ?, ?, 1, 'unwritten')", formatDay(date), count, fingerprint);
    });
    return { date, count, fingerprint };
  }

  /**
   * Writes the last log file of the first `count` records, which is not
   * full, and its record hash list, over those of the day before; nothing
   * if `count` ends a full file. The file is at most 99 lines and is
   * built whole in one buffer, which is let go before the card state file
   * is written. Records after `count` may be written meanwhile and are not
   * in it.
   */
  async #writeLastFile(count: number): Promise<void> {
    const sql = this.ctx.storage.sql;
    const before = count - (count % LINES_PER_FILE);
    // Every full file is in the bucket by now (`#moveFullFiles`): the object keeps no record before the last file.
    const { earlier } = sql.exec<{ earlier: number }>("SELECT COUNT(*) AS earlier FROM records WHERE seq <= ?", before).one();
    if (earlier !== 0) throw new Error("the stored records are not those of the last log file");
    if (count > before) await this.#writeProofLogFile(before, count);
  }

  /**
   * Writes the card state file of `date` from the copy of the card
   * state table, one batch of rows at a time, holding no more than one
   * batch however many cards there are. The copy is read twice: once
   * for the length and the SHA-256 of the file, which are given to the
   * bucket with it, then as the stream that is written. Every row is
   * checked as it is written (protocol/, `cardStateFileWriter`), so a row
   * not in its format, or out of order, stops the publication in the first
   * reading, before anything of the file is written.
   */
  async #writeCardStateFile(date: Day): Promise<void> {
    await this.#writeStreamed(cardStateFileKey(date), () => this.#cardStateChunks());
  }

  /**
   * Writes the object `key` of what `chunks()` gives, holding no more than a
   * chunk of it: `chunks()` is read twice, once for the length and the
   * SHA-256, which are given to the bucket with it, then as the stream that
   * is written (`writeStreamAndReadBack`). Returns the length and the SHA-256.
   */
  async #writeStreamed(key: string, chunks: () => AsyncGenerator<Uint8Array>, headers = DAILY_JSON_LINES): Promise<{ length: number; sha256: string }> {
    const { length, sha256 } = await lengthAndSha256(chunks());
    await writeStreamAndReadBack(this.bucket(), key, { stream: streamOf(chunks()), length, sha256 }, headers);
    return { length, sha256 };
  }

  readonly #faceMapRetries = new Retries(this.ctx.storage.sql, "face-map", LONGEST_RETRY_MS);

  // Enabled separately for each log (docs/face-list.md, "公布卡面對照檔").
  // This runs after the summary attempt, independently of its result.
  #dailyFaceMap: TimedWork = {
    due: () => {
      if ((this.env as { PUBLISH_FACE_MAP?: string }).PUBLISH_FACE_MAP !== this.settings.kind) return null;
      if (this.#paused || this.#rebuilding() || this.#pendingRedaction()) return null;
      const line = this.lastPublished();
      if (!line || this.ctx.storage.kv.get<number>("face-map-day") === line.date) return null;
      return this.#faceMapRetries.againAt() ?? 0;
    },
    run: async time => {
      const sql = this.ctx.storage.sql;
      try {
        this.#checkViews();
        const date = this.lastPublished()!.date;
        const chunks = await faceMap(sql, this.env, this.settings.kind);
        await this.#writeStreamed("face-map.jsonl", chunks, { contentType: TYPE_JSON_LINES, cacheControl: PROOF_LOG_PAGE_REVALIDATE });
        this.ctx.storage.kv.put("face-map-day", date);
        this.#faceMapRetries.succeeded();
      } catch (e) {
        this.#faceMapRetries.failedAt(time);
        logFailure("face_map_not_written", e);
      } finally {
        dropFaceMap(sql);
      }
    },
  };

  /** The declaration summary being written, if it is: a rebuild from the proof log does not begin inside it. */
  #summarizing: Promise<void> | null = null;

  /** The failures in a row of writing the declaration summary, and when it is tried again. */
  readonly #summaryRetries = new Retries(this.ctx.storage.sql, "summary", LONGEST_RETRY_MS);

  /**
   * Writing the declaration summary of the newest line of the fingerprint
   * file (spec/declaration-summary.md), once for each line: due as soon as
   * the line is in the bucket's fingerprint file, which the publication
   * that wrote it runs just before this in the same alarm; after a
   * failure, not before the wait of the failures in a row so far is over
   * (`Retries`). It is apart from the publication, so that a summary that
   * cannot be written never holds a line up (the maintainer's decision on
   * #665): the line, the last log file and the card state file are
   * published all the same, and the summary is tried again until a newer
   * line is written. The date of that line is then skipped: it has no
   * summary, `summary/latest.jsonl` stays the one before, and the next
   * line's summary is written as any other.
   *
   * The summary has the count of its line, not the count when it is
   * written: it is read from the views' rows of the line's records alone,
   * so it needs the views at least at that count; it waits for them to be
   * at the last record (`#viewsAtLastRecord`).
   *
   * Not while the proof log is paused or a rebuild from it runs, as the
   * publication.
   */
  #dailySummary: TimedWork = {
    due: () => {
      if (this.#paused || this.#rebuilding()) return null;
      const line = this.#lineToSummarize();
      return line === null ? null : (this.#summaryRetries.againAt() ?? 0);
    },
    run: async (time) => {
      try {
        this.#summarizing = this.#summarizeNewestLine();
        await this.#summarizing;
        this.#summaryRetries.succeeded();
      } catch (e) {
        this.#summaryRetries.failedAt(time);
        logFailure("summary_not_written", e);
      } finally {
        this.#summarizing = null;
      }
    },
  };

  /** The newest line of `published`, if it is in the bucket and its declaration summary is not written yet; otherwise null. */
  #lineToSummarize(): { date: Day; count: number } | null {
    const sql = this.ctx.storage.sql;
    const row = sql.exec<{ date: string; count: number; in_bucket: number }>("SELECT date, count, in_bucket FROM published ORDER BY date DESC LIMIT 1").toArray()[0];
    if (row === undefined || row.in_bucket !== 1) return null;
    const written = sql.exec<{ date: string }>("SELECT date FROM summary_written WHERE id = 1").toArray()[0]?.date;
    if (written !== undefined && written >= row.date) return null;
    const date = parseDay(row.date);
    if (date === null) throw new Error("published: a date is not a date");
    return { date, count: row.count };
  }

  /** A lost PUT reply can leave either summary in latest. Resolve its saved intent before editing the file. */
  async #latestSummaryCount(): Promise<number | undefined> {
    const sql = this.ctx.storage.sql;
    const intended = sql.exec<{ count: number; sha: string; verified: number; previous_count: number | null }>("SELECT count, sha, verified, previous_count FROM latest_summary_write WHERE id = 1").toArray()[0];
    if (intended?.verified) return intended.count;
    if (intended) {
      const latest = await this.bucket().get(SUMMARY_LATEST);
      if (latest && (await lengthAndSha256(latest.body)).sha256 === intended.sha) {
        sql.exec("UPDATE latest_summary_write SET verified = 1 WHERE id = 1");
        return intended.count;
      }
      return intended.previous_count ?? undefined;
    }
    return undefined;
  }

  /** Writes the declaration summary of the newest line (`#lineToSummarize`), then notes it written. */
  async #summarizeNewestLine(): Promise<void> {
    const line = this.#lineToSummarize();
    if (line === null) return;
    if (!this.#viewsAtLastRecord) throw new Error(VIEWS_BEHIND);
    await this.#writeSummary(line.date, line.count);
  }

  /**
   * Writes the declaration summary of `date`, the history of every card
   * after the first `count` records (spec/declaration-summary.md), from
   * the views' rows of those records, one batch of cards at a time, as
   * the card state file is written: read twice, once for the length and
   * the SHA-256, then as the stream that is written. Then the same bytes
   * under the name of the newest (`SUMMARY_LATEST`), read from the file
   * just written, and the summaries of the dates before the last 7 are
   * deleted. A card whose history cannot be written as a row stops it
   * before anything of the summary is written.
   */
  async #writeSummary(date: Day, count: number): Promise<void> {
    const bucket = this.bucket();
    const { length, sha256 } = await this.#writeStreamed(summaryKey(date), () => this.#summaryChunks(count));
    const dated = await bucket.get(summaryKey(date));
    if (dated === null) throw new Error(`${summaryKey(date)} is not in the bucket after it was written`);
    const previousCount = await this.#latestSummaryCount();
    this.ctx.storage.sql.exec("INSERT OR REPLACE INTO latest_summary_write VALUES (1, ?, ?, 0, ?)", count, sha256, previousCount ?? null);
    await writeStreamAndReadBack(bucket, SUMMARY_LATEST, { stream: dated.body, length, sha256 }, DAILY_JSON_LINES);
    this.ctx.storage.sql.exec("UPDATE latest_summary_write SET verified = 1 WHERE id = 1");
    const sql = this.ctx.storage.sql;
    // Keep the recovery inventory through the first successful summary. Later dates prune normally.
    const retained = new Set(sql.exec<{ key: string }>(
      "SELECT key FROM unmatched_snapshots WHERE NOT EXISTS (SELECT 1 FROM summary_written WHERE date < ?)", formatDay(date),
    ).toArray().map(row => row.key));
    await deleteOldSummaries(bucket, date, retained);
    sql.exec("INSERT OR REPLACE INTO summary_written (id, date) VALUES (1, ?)", formatDay(date));
  }

  /**
   * The declaration summary of the first `count` records, as one chunk of
   * bytes for each batch of `SUMMARY_BATCH` cards, in the order of their
   * ordinals (views.ts, `summaryRecords`). Like `#cardStateChunks`, each
   * batch is read after a timer has run out, so the object takes the
   * requests that came meanwhile.
   */
  async *#summaryChunks(count: number): AsyncGenerator<Uint8Array> {
    const sql = this.ctx.storage.sql;
    const write = declarationSummaryWriter(this.settings.kind);
    const encoder = new TextEncoder();
    for (let after = 0; ; ) {
      const batch = summaryRecords(sql, scopeOf(this.settings.kind), after, SUMMARY_BATCH, count);
      if (batch === null) return;
      let text = "";
      for (const card of summaryCards(batch.records)) text += write(card);
      yield encoder.encode(text);
      after = batch.last;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  /**
   * The card state file of the copy of the card state table, as one
   * chunk of bytes for each batch of `CARD_STATE_BATCH` rows. Each batch is
   * read when the chunk before it has been taken, and only after a timer
   * has run out: the object takes the requests that came meanwhile, so a
   * submission waits for one batch, not for the whole file. Without the
   * timer the first reading, which waits only for the hash of each chunk,
   * would not let any request in until it had read every card.
   */
  async *#cardStateChunks(): AsyncGenerator<Uint8Array> {
    const sql = this.ctx.storage.sql;
    const write = cardStateFileWriter(this.settings.kind);
    const encoder = new TextEncoder();
    for (let after: CardRow | null = null; ; ) {
      const rows = copiedCards(sql, after, CARD_STATE_BATCH);
      if (rows.length === 0) return;
      let text = "";
      for (const row of rows) text += write(row);
      yield encoder.encode(text);
      after = rows.at(-1)!;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  /**
   * The fingerprint file as this object would write it now: every row of
   * `published` as its line, in order of date; and whether a row is not in
   * the bucket's file yet.
   *
   * Throws `FingerprintFileDiffers` unless the bucket's fingerprint file is
   * the beginning of it: no file, an empty one, one that lacks lines at its
   * end or ends inside a line are all beginnings, and are written over with
   * the whole. A file with a line the object does not keep, or with a line
   * that is not the object's, is not: the object never takes a line out of
   * the published file, and never changes one. The ETag of the file that
   * was compared comes with the answer (null when there was none), so that
   * the write can be made over that file and no other.
   */
  async #fingerprintFileToWrite() {
    const rows = this.ctx.storage.sql.exec<{ date: string; count: number; fingerprint: string; in_bucket: number }>("SELECT date, count, fingerprint, in_bucket FROM published ORDER BY date").toArray();
    const file = new TextEncoder().encode(rows.map((row) => fingerprintLine(this.#lineOf(row))).join(""));
    const stored = await this.bucket().get(FINGERPRINT_FILE);
    let storedBytes = 0;
    if (stored !== null) {
      const there = new Uint8Array(await stored.arrayBuffer());
      storedBytes = there.length;
      if (there.length > file.length || there.some((byte, i) => byte !== file[i])) throw new FingerprintFileDiffers("the bucket's fingerprint file is not the beginning of the object's");
    }
    const prefix = file.subarray(0, storedBytes);
    const lf = 0x0a;
    const completeBytes = prefix.lastIndexOf(lf) + 1;
    const completeLines = prefix.reduce((lines, byte) => lines + Number(byte === lf), 0);
    return { file, completeBytes, lastCompleteDate: rows[completeLines - 1]?.date ?? null,
      partialDate: storedBytes > completeBytes ? rows[completeLines]!.date : null, lastDate: rows.at(-1)?.date ?? null, behind: rows.some((row) => row.in_bucket === 0), etag: stored?.etag ?? null };
  }

  /**
   * Writes the fingerprint file from the rows of `published`, if a row is
   * not in the bucket's file yet: every line, in one object that replaces
   * the one there (which is the beginning of it, or this throws), read back
   * before the rows are marked as in the bucket.
   */
  async #writeFingerprintFile(): Promise<void> {
    const { file, lastDate, behind, etag } = await this.#fingerprintFileToWrite();
    if (!behind) return;
    if (lastDate !== formatDay(taiwanDay(now().getTime()))) throw new Error("the publication date changed");
    // Only over the file that was just compared: one that changed since is not written over, and is compared at the next try.
    await writeAndReadBack(this.bucket(), FINGERPRINT_FILE, file, DAILY_JSON_LINES, { etag });
    // The rows that were written: one written meanwhile is not among them.
    this.ctx.storage.sql.exec("UPDATE published SET in_bucket = 1 WHERE date <= ?", lastDate);
  }

  /** The failures in a row of a step of the rebuild that could not be made (the bucket did not answer), and when it is tried again. */
  readonly #rebuildRetries = new Retries(this.ctx.storage.sql, "rebuild", LONGEST_RETRY_MS);

  /** Whether a rebuild from the proof log is running: begun and neither put in place nor refused. No challenge is issued and no record taken meanwhile. */
  #rebuilding(): boolean {
    return this.ctx.storage.sql.exec("SELECT 1 FROM rebuild_state WHERE id = 1 AND status = 'running'").toArray().length !== 0;
  }

  /** What is known of the last rebuild from the proof log this object began, or null if it never began one. */
  async rebuildStatus(): Promise<RebuildProgress | null> {
    this.#checkTables();
    await this.#startingRebuild;
    return rebuildProgress(this.ctx.storage.sql);
  }

  /**
   * Begins the rebuild from the proof log named `token` (ADR-0033; rebuild.ts),
   * unless the last rebuild this object began has that name: a rebuild is
   * made once for each name, whether it ended with a swap or was refused.
   * The steps are the alarm's (`#rebuild`). Returns whether one was begun.
   *
   * `protected`: what calls it is the object itself, when it starts with a
   * name it has not made a rebuild for, and the test build.
   */
  protected async beginRebuild(token: string): Promise<boolean> {
    return this.#withFileWork(() => this.#beginRebuild(token));
  }

  async #beginRebuild(token: string): Promise<boolean> {
    this.#checkTables();
    if (rebuildProgress(this.ctx.storage.sql)?.token === token) return false;
    // Not while the views are being filled, a full file moved, the proof log published or its summary written: they
    // read and write what a rebuild reads and replaces. (A publication or a summary that fails is its own piece's to say.)
    await this.#resumeRedaction();
    await this.viewsFilling;
    await this.#moving;
    await this.#publishing?.catch(() => undefined);
    await this.#summarizing?.catch(() => undefined);
    if (this.#pendingPublication()) await this.#publish();
    await beginRebuild(this.ctx.storage, this.bucket(), token, now().getTime());
    this.#rebuildRetries.succeeded();
    console.log(JSON.stringify({ event: "rebuild_begun", token }));
    await this.#setAlarmWithoutFailing();
    return true;
  }

  /**
   * The rebuild from the proof log, one step each time the alarm rings: a
   * log file, or the records the object keeps (rebuild.ts, `rebuildStep`).
   * Due at once while a rebuild is running; after a step that failed
   * without ending the rebuild (the bucket did not answer), when the wait
   * of the failures in a row is over (`Retries`).
   *
   * - A step is one transaction, so a rebuild that breaks off anywhere
   *   leaves every table the object answers from as it was, and goes on
   *   from the last step that was made when the alarm next rings, also
   *   after the object started again.
   * - The last step puts the result in place only if it is the proof log of
   *   the last published line; otherwise the rebuild ends `refused`, with
   *   the reason, and nothing has changed.
   * - After a swap the states of the cards are this build's rules', so the
   *   proof log is no longer paused for its version, and the views are at
   *   the last record. The card state file of the last published date is
   *   written again at once, from the states the rebuild computed for that
   *   line's count, for a re-verifier to compare (spec/record-rules.md,
   *   "The card state file"). Writing it is this piece's last step: if it
   *   fails, or the object stops before it, it is due again until the file
   *   is in the bucket.
   * - One line is written for each step, with the count so far, and one
   *   when it ends.
   *
   * The proof log is not published while a rebuild runs (`#dailyPublication`):
   * the date that changes meanwhile gets its line once the rebuild is over.
   * Full files wait until the swap so the public and deferred histories stay at the rebuild boundary.
   */
  #rebuild: TimedWork = {
    due: () => (this.#rebuilding() || publishedStatesDate(this.ctx.storage.sql) !== null ? (this.#rebuildRetries.againAt() ?? 0) : null),
    run: async (time) => {
      const sql = this.ctx.storage.sql;
      if (this.#rebuilding()) {
        try {
          const step = await rebuildStep(this.ctx.storage, this.bucket(), { kind: this.settings.kind, platforms: this.settings.platforms, today: taiwanDay(time), time });
          this.#rebuildRetries.succeeded();
          const progress = rebuildProgress(sql)!;
          console.log(JSON.stringify({ event: step === "done" ? "rebuild_swapped" : "rebuild_step", token: progress.token, records: progress.records }));
          if (step === "more") return;
          this.#paused = false;
          this.#viewsAtLastRecord = true;
          this.#fillRetries.succeeded();
        } catch (e) {
          if (e instanceof RebuildRefused) {
            if (sql.exec("SELECT 1 FROM missing_redaction_records").toArray().length) this.#paused = true;
            const progress = rebuildProgress(sql)!;
            console.log(JSON.stringify({ event: "rebuild_refused", token: progress.token, records: progress.records, reason: progress.reason }));
          } else {
            this.#rebuildRetries.failedAt(time);
            logFailure("rebuild_step_failed", e);
          }
          return;
        }
      }
      // The swap is made, now or before the object last stopped: the card state file is written from the states it
      // left for that (rebuild.ts, `PUBLISHED_STATES`), which are kept until the file is in the bucket.
      const date = publishedStatesDate(sql);
      if (date === null) return;
      try {
        copyCards(sql, PUBLISHED_STATES);
        try {
          await this.#writeCardStateFile(date);
        } finally {
          dropCardsCopy(sql);
        }
        dropPublishedStates(sql);
        this.#rebuildRetries.succeeded();
      } catch (e) {
        this.#rebuildRetries.failedAt(time);
        logFailure("rebuild_card_state_file_not_written", e);
      }
    },
  };

  /** Every piece of timed work of the object (TimedWork). Whatever comes to need the alarm is added here. */
  protected timedWork(): readonly TimedWork[] {
    return [this.#expiredChallenges, this.#expiredFacePermits, this.#rebuild, this.#viewsBehind, this.#dailyPublication, this.#fullFiles, this.#dailySummary, this.#dailyFaceMap];
  }

  /**
   * Sets the alarm for the earliest piece of timed work, or removes it if
   * none has anything to do. Called whenever a `due()` may have changed.
   *
   * An alarm that is already set for that time or sooner is left as it is.
   * Setting it again would move it at least `MIN_ALARM_WAIT_MS` ahead of
   * now each time, and this is called for every challenge issued: with
   * work that is due and challenges coming more often than that, the alarm
   * would never ring. An alarm left sooner than the work needs rings with
   * nothing due, and is then set for the right time. The alarm that rang is
   * no longer set while its handler runs, so when the handler ends, having
   * called this last, an alarm is set that is no later than the work needs:
   * the one this call sets, or a sooner one set while the handler ran.
   *
   * The wait is measured on the object's clock and set on the runtime's;
   * the two differ only in the test build.
   */
  protected async setAlarmForTimedWork(): Promise<void> {
    const dues = this.#replaced ? [] : this.timedWork().map((work) => work.due()).filter((due) => due !== null);
    if (dues.length === 0) return this.ctx.storage.deleteAlarm();
    const wanted = Date.now() + Math.max(MIN_ALARM_WAIT_MS, Math.min(...dues) - now().getTime());
    const set = await this.ctx.storage.getAlarm();
    if (set === null || set > wanted) await this.ctx.storage.setAlarm(wanted);
  }

  /** The alarm: each piece of timed work that is due runs once, and the alarm is set again. */
  override async alarm(): Promise<void> {
    await this.#withFileWork(() => this.#runAlarm());
  }

  async #runAlarm(): Promise<void> {
    // With tables of another version the object does nothing, and asks for no further alarm. Nor does the object of a proof log that was cleared.
    if (!this.#tablesAreThisVersion || this.#replaced) return;
    try {
      await this.#resumeRedaction();
    } catch (error) {
      logFailure("redaction_not_finished", error);
    }
    const time = now().getTime();
    for (const work of this.timedWork()) {
      const due = work.due();
      if (due !== null && due <= time) await work.run(time);
    }
    await this.setAlarmForTimedWork();
    if (this.#pendingRedaction()) {
      const retry = Date.now() + 60_000;
      const scheduled = await this.ctx.storage.getAlarm();
      if (scheduled === null || retry < scheduled) await this.ctx.storage.setAlarm(retry);
    }
  }
}

/** A CRL date as the mirror told it, as a day. */
function crlDay(crlDate: string): Day {
  const day = parseDay(crlDate);
  if (day === null) throw new Error("newest_crls: crl_date is not a date");
  return day;
}

/**
 * The proof log's object. Its name is a setting of the environment
 * (`PROOF_LOG_OBJECT_NAME`): clearing the test log is giving it a new name
 * (ADR-0028).
 */
export function proofLogOf(env: Env): DurableObjectStub<ProofLog> {
  return env.PROOF_LOG.get(env.PROOF_LOG.idFromName(env.PROOF_LOG_OBJECT_NAME));
}
